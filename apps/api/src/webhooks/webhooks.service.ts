import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { Webhook } from '@prisma/client';
import { createHmac, randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { JobsService } from '../jobs/jobs.service';
import { allowPrivateWebhooks, jwtSecret } from '../config/env';
import type { AuthUser } from '../auth/auth.types';
import { envelope, pageArgs, PageQueryDto } from '../common/lms/page';
import { postJson, webhookUrlProblem } from './safe-request';
import { CreateWebhookDto, UpdateWebhookDto } from './webhooks.dto';

const MAX_PER_WORKSPACE = 10;

/**
 * Derived from the server key and the webhook, so a database leak does not expose signing secrets.
 * Rotating increases `secretVersion`; changing JWT_SECRET changes every webhook secret.
 */
export const signingSecret = (w: { id: string; secretVersion: number }) =>
  'whsec_' +
  createHmac('sha256', jwtSecret())
    .update(`webhook:${w.id}:${w.secretVersion}`)
    .digest('hex');

/** `t=<unix seconds>,v1=<hmac>` over `<t>.<body>`; receivers should also reject old timestamps. */
export const signature = (secret: string, timestamp: number, body: string) =>
  `t=${timestamp},v1=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`;

@Injectable()
export class WebhooksService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
  ) {}

  onModuleInit() {
    this.jobs.register('webhook.deliver', {
      run: (p: { deliveryId: string }) => this.deliver(p.deliveryId),
      exhausted: async (p: { deliveryId: string }) => {
        await this.prisma.webhookDelivery.updateMany({
          where: { id: p.deliveryId, status: 'PENDING' },
          data: { status: 'FAILED' },
        });
      },
    });
  }

  private view(w: Webhook) {
    return {
      id: w.id,
      url: w.url,
      description: w.description,
      events: w.events,
      active: w.active,
      createdAt: w.createdAt,
      updatedAt: w.updatedAt,
    };
  }

  private assertUrl(url: string) {
    const problem = webhookUrlProblem(url, allowPrivateWebhooks());
    if (problem) throw new BadRequestException(problem);
  }

  private async owned(workspaceId: string, id: string) {
    const w = await this.prisma.webhook.findFirst({
      where: { id, workspaceId },
    });
    if (!w) throw new NotFoundException('Webhook not found');
    return w;
  }

  async list(workspaceId: string) {
    const rows = await this.prisma.webhook.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      include: { deliveries: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });
    return rows.map(({ deliveries, ...w }) => ({
      ...this.view(w),
      lastDelivery: deliveries[0]
        ? {
            status: deliveries[0].status,
            createdAt: deliveries[0].createdAt,
          }
        : null,
    }));
  }

  /** The signing secret is returned here and by `rotateSecret` only. */
  async create(user: AuthUser, dto: CreateWebhookDto) {
    this.assertUrl(dto.url);
    const count = await this.prisma.webhook.count({
      where: { workspaceId: user.workspaceId },
    });
    if (count >= MAX_PER_WORKSPACE)
      throw new ConflictException(
        `A workspace can have at most ${MAX_PER_WORKSPACE} webhooks`,
      );
    const w = await this.prisma.webhook.create({
      data: {
        workspaceId: user.workspaceId,
        url: dto.url,
        description: dto.description || null,
        events: dto.events,
        createdById: user.id,
      },
    });
    return { ...this.view(w), secret: signingSecret(w) };
  }

  async update(workspaceId: string, id: string, dto: UpdateWebhookDto) {
    await this.owned(workspaceId, id);
    if (dto.url !== undefined) this.assertUrl(dto.url);
    const w = await this.prisma.webhook.update({
      where: { id },
      data: {
        url: dto.url,
        description: dto.description,
        events: dto.events,
        active: dto.active,
      },
    });
    return this.view(w);
  }

  async rotateSecret(workspaceId: string, id: string) {
    await this.owned(workspaceId, id);
    const w = await this.prisma.webhook.update({
      where: { id },
      data: { secretVersion: { increment: 1 } },
    });
    return { ...this.view(w), secret: signingSecret(w) };
  }

  async remove(workspaceId: string, id: string) {
    await this.owned(workspaceId, id);
    await this.prisma.webhook.delete({ where: { id } });
    return { id, deleted: true };
  }

  async deliveries(workspaceId: string, id: string, q: PageQueryDto) {
    await this.owned(workspaceId, id);
    const { page, pageSize, skip, take } = pageArgs(q);
    const where = { webhookId: id };
    const [items, total] = await Promise.all([
      this.prisma.webhookDelivery.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip,
        take,
      }),
      this.prisma.webhookDelivery.count({ where }),
    ]);
    return envelope(items, total, page, pageSize);
  }

  /** Queues a sample event so an integration can be checked without waiting for real activity. */
  async sendTest(workspaceId: string, id: string) {
    const w = await this.owned(workspaceId, id);
    if (!w.active)
      throw new ConflictException('Turn the webhook on before testing it');
    const workspace = await this.prisma.workspace.findUniqueOrThrow({
      where: { id: workspaceId },
      select: { id: true, name: true, slug: true },
    });
    const eventId = `test_${randomUUID()}`;
    return this.queue(
      id,
      eventId,
      'webhook.test',
      JSON.stringify({
        id: eventId,
        type: 'webhook.test',
        createdAt: new Date(),
        workspace,
        data: { message: 'This is a test event from GurukulX.' },
      }),
    );
  }

  /** Sends the stored body of an earlier delivery again, as a new delivery. */
  async redeliver(workspaceId: string, id: string, deliveryId: string) {
    const w = await this.owned(workspaceId, id);
    if (!w.active)
      throw new ConflictException('Turn the webhook on before resending');
    const d = await this.prisma.webhookDelivery.findFirst({
      where: { id: deliveryId, webhookId: id },
    });
    if (!d) throw new NotFoundException('Delivery not found');
    return this.queue(id, d.eventId, d.eventType, d.payload);
  }

  private queue(
    webhookId: string,
    eventId: string,
    eventType: string,
    payload: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const d = await tx.webhookDelivery.create({
        data: { webhookId, eventId, eventType, payload },
      });
      await this.jobs.enqueue('webhook.deliver', { deliveryId: d.id }, { tx });
      return d;
    });
  }

  private async deliver(deliveryId: string) {
    const d = await this.prisma.webhookDelivery.findUnique({
      where: { id: deliveryId },
      include: { webhook: true },
    });
    if (!d || d.status === 'SUCCESS') return; // the webhook was removed, or a retry after success
    if (!d.webhook.active) {
      await this.prisma.webhookDelivery.updateMany({
        where: { id: deliveryId },
        data: { status: 'FAILED', error: 'The webhook is turned off' },
      });
      return;
    }
    const timestamp = Math.floor(Date.now() / 1000);
    let status: number | null = null;
    let error: string | null = null;
    try {
      status = await postJson(
        d.webhook.url,
        d.payload,
        {
          'X-GurukulX-Event': d.eventType,
          'X-GurukulX-Delivery': d.id,
          'X-GurukulX-Signature': signature(
            signingSecret(d.webhook),
            timestamp,
            d.payload,
          ),
        },
        { allowPrivate: allowPrivateWebhooks() },
      );
      if (status < 200 || status > 299)
        error = `The receiver answered with status ${status}`;
    } catch (e) {
      error = (e as Error).message || 'Connection failed';
    }
    await this.prisma.webhookDelivery.updateMany({
      where: { id: deliveryId },
      data: {
        attempts: { increment: 1 },
        lastAttemptAt: new Date(),
        responseStatus: status,
        error: error?.slice(0, 500) ?? null,
        ...(error ? {} : { status: 'SUCCESS', deliveredAt: new Date() }),
      },
    });
    if (error) throw new Error(error); // lets the queue schedule the retry
  }
}
