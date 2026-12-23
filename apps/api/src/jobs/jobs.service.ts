import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { Job, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export type Tx = Prisma.TransactionClient;
export type JobPayload = Record<string, Prisma.InputJsonValue | null>;

interface Handler {
  /**
   * `atomic`: only touches the database. It runs in the same transaction that marks the job done, so its
   * effects happen exactly once. Everything else (SMTP, HTTP) is at-least-once.
   */
  atomic?: (tx: Tx, payload: never, job: Job) => Promise<void>;
  run?: (payload: never, job: Job) => Promise<void>;
  /** Called once when the last attempt has failed. */
  exhausted?: (payload: never, error: string) => Promise<void>;
}

const BATCH = 10;
/** A worker that died mid-job leaves it RUNNING; another one may take over after this long. */
const STALE_MS = 10 * 60_000;
const DAY = 86_400_000;

/** 30s, 2m, 8m, 32m, ~2h: six attempts spread over a little under three hours. */
export const retryDelayMs = (attempt: number) => 30_000 * 4 ** (attempt - 1);

/**
 * Background work stored in PostgreSQL, so it survives restarts and can be enqueued in the same transaction
 * as the change that caused it. Any number of API instances may run workers: jobs are claimed with
 * FOR UPDATE SKIP LOCKED.
 */
@Injectable()
export class JobsService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(JobsService.name);
  private readonly handlers = new Map<string, Handler>();
  private timer?: NodeJS.Timeout;
  private stopping = false;
  private current: Promise<unknown> = Promise.resolve();
  private lastMaintenance = 0;

  constructor(private readonly prisma: PrismaService) {}

  /** Tests drain the queue explicitly; elsewhere the worker runs unless JOBS_ENABLED=false. */
  private enabled() {
    const v = (process.env.JOBS_ENABLED ?? '').toLowerCase();
    return v ? v === 'true' : process.env.JEST_WORKER_ID === undefined;
  }

  register(type: string, handler: Handler) {
    if (this.handlers.has(type))
      throw new Error(`Duplicate job handler: ${type}`);
    this.handlers.set(type, handler);
  }

  /** Pass `tx` to make the job part of the caller's transaction. */
  async enqueue(
    type: string,
    payload: JobPayload,
    opts: { tx?: Tx; maxAttempts?: number; runAt?: Date } = {},
  ) {
    await (opts.tx ?? this.prisma).job.create({
      data: {
        type,
        payload,
        maxAttempts: opts.maxAttempts,
        // The clock that `claim` compares with. The default comes from another one, which may run ahead.
        runAt: opts.runAt ?? new Date(),
      },
    });
  }

  onApplicationBootstrap() {
    if (this.enabled()) this.schedule(0);
  }

  async onApplicationShutdown() {
    this.stopping = true;
    if (this.timer) clearTimeout(this.timer);
    await this.current; // finish what was started instead of leaving it for the stale-job timeout
  }

  private schedule(ms: number) {
    if (this.stopping) return;
    this.timer = setTimeout(() => {
      this.current = this.tick();
    }, ms);
  }

  private async tick() {
    const idle = Number(process.env.JOBS_POLL_MS) || 1000;
    let next = idle;
    try {
      if ((await this.runDue()) === BATCH) next = 0;
      if (Date.now() - this.lastMaintenance > 3_600_000) {
        this.lastMaintenance = Date.now();
        await this.maintenance();
      }
    } catch (e) {
      // e.g. the database is restarting: back off and keep the worker alive
      this.logger.error(`Worker error: ${(e as Error).message}`);
      next = Math.max(idle, 10_000);
    }
    this.schedule(next);
  }

  /** Runs everything that is due, including jobs those jobs enqueue. */
  async drain(): Promise<number> {
    let total = 0;
    for (;;) {
      const n = await this.runDue();
      if (n === 0) return total;
      total += n;
    }
  }

  private async claim(): Promise<Job[]> {
    const now = new Date();
    const iso = now.toISOString();
    const stale = new Date(now.getTime() - STALE_MS).toISOString();
    return this.prisma.$queryRaw<Job[]>`
      UPDATE "Job"
      SET "status" = 'RUNNING', "attempts" = "attempts" + 1,
          "lockedAt" = CAST(${iso}::text AS timestamp)
      WHERE "id" IN (
        SELECT "id" FROM "Job"
        WHERE ("status" = 'PENDING' AND "runAt" <= CAST(${iso}::text AS timestamp))
           OR ("status" = 'RUNNING' AND "lockedAt" < CAST(${stale}::text AS timestamp))
        ORDER BY "runAt", "createdAt"
        LIMIT ${BATCH}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING *`;
  }

  private async runDue(): Promise<number> {
    const jobs = await this.claim();
    await Promise.all(jobs.map((j) => this.execute(j)));
    return jobs.length;
  }

  private async execute(job: Job) {
    const handler = this.handlers.get(job.type);
    const done = { status: 'DONE' as const, finishedAt: new Date() };
    // Only the worker that currently holds the job may finish it.
    const mine = {
      id: job.id,
      status: 'RUNNING' as const,
      attempts: job.attempts,
    };
    try {
      if (!handler) throw new Error(`No handler for job type "${job.type}"`);
      if (job.attempts > job.maxAttempts)
        throw new Error('Worker stopped while running the last attempt');
      if (handler.atomic) {
        const { atomic } = handler;
        await this.prisma.$transaction(
          async (tx) => {
            const { count } = await tx.job.updateMany({
              where: mine,
              data: { ...done, lastError: null },
            });
            if (count) await atomic(tx, job.payload as never, job);
          },
          { timeout: 30_000 },
        );
      } else {
        await handler.run?.(job.payload as never, job);
        await this.prisma.job.updateMany({
          where: mine,
          data: { ...done, lastError: null },
        });
      }
    } catch (e) {
      const error = (e as Error).message.slice(0, 500);
      const last = job.attempts >= job.maxAttempts || !handler;
      this.logger.warn(
        `Job ${job.type} ${job.id} attempt ${job.attempts}/${job.maxAttempts} failed: ${error}`,
      );
      await this.prisma.job.updateMany({
        where: mine,
        data: last
          ? { status: 'FAILED', lastError: error, finishedAt: new Date() }
          : {
              status: 'PENDING',
              lastError: error,
              lockedAt: null,
              runAt: new Date(Date.now() + retryDelayMs(job.attempts)),
            },
      });
      if (last && handler?.exhausted) {
        try {
          await handler.exhausted(job.payload as never, error);
        } catch (e2) {
          this.logger.error(
            `Failure hook of ${job.type} ${job.id} failed: ${(e2 as Error).message}`,
          );
        }
      }
    }
  }

  /** Drops finished work and expired credentials so these tables do not grow without bound. */
  async maintenance(now = Date.now()) {
    const before = (days: number) => new Date(now - days * DAY);
    await this.prisma.job.deleteMany({
      where: {
        OR: [
          { status: 'DONE', finishedAt: { lt: before(7) } },
          { status: 'FAILED', finishedAt: { lt: before(30) } },
        ],
      },
    });
    await this.prisma.webhookDelivery.deleteMany({
      where: { createdAt: { lt: before(30) }, status: { not: 'PENDING' } },
    });
    await this.prisma.refreshToken.deleteMany({
      where: { expiresAt: { lt: before(1) } },
    });
    await this.prisma.passwordResetToken.deleteMany({
      where: { expiresAt: { lt: before(7) } },
    });
    await this.prisma.emailVerificationToken.deleteMany({
      where: { expiresAt: { lt: before(7) } },
    });
  }
}
