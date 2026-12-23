import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  PayloadTooLargeException,
  ServiceUnavailableException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { JobsService } from '../jobs/jobs.service';
import { StorageService } from '../storage/storage.service';
import {
  ALLOWED_MIME_TYPES,
  maxPresignedBytes,
  maxUploadBytes,
  PENDING_TTL_MS,
  workspaceLimitBytes,
} from './media.constants';

const DOWNLOAD_TTL = 300;
const UPLOAD_TTL = 900;

type MediaRow = {
  id: string;
  workspaceId: string;
  url: string | null;
  storageKey: string | null;
  filename: string;
  mimeType: string;
  size: bigint;
  status: string;
  uploadedById: string | null;
  createdAt: Date;
};

export function sanitizeFilename(name: string): string {
  const base = (name ?? '').replace(/\\/g, '/').split('/').pop() ?? '';
  const cleaned = base
    .normalize('NFKD')
    .replace(/[^\w.\- ]+/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^[.-]+/, '');
  const out = cleaned.slice(-100);
  return out || 'file';
}

export function typeBucket(
  mime: string,
): 'image' | 'video' | 'document' | 'other' {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('application/') || mime.startsWith('text/'))
    return 'document';
  return 'other';
}

@Injectable()
export class MediaService implements OnModuleInit {
  private readonly logger = new Logger(MediaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly jobs: JobsService,
  ) {}

  onModuleInit() {
    // Files of a deleted workspace: their rows are gone, so only the keys are known.
    this.jobs.register('storage.delete', {
      run: async (p: { keys: string[] }) => {
        if (!this.storage.isConfigured()) return;
        for (const key of p.keys) await this.storage.delete(key);
      },
    });
  }

  private requireStorage() {
    if (!this.storage.isConfigured()) {
      throw new ServiceUnavailableException('Object storage is not configured');
    }
  }

  private assertMime(mime: string) {
    if (!ALLOWED_MIME_TYPES.has((mime ?? '').toLowerCase())) {
      throw new UnsupportedMediaTypeException(
        `File type "${mime}" is not allowed`,
      );
    }
  }

  private buildKey(workspaceId: string, filename: string) {
    return `workspaces/${workspaceId}/${new Date().getUTCFullYear()}/${randomUUID()}-${sanitizeFilename(filename)}`;
  }

  private present(m: MediaRow) {
    return {
      id: m.id,
      filename: m.filename,
      mimeType: m.mimeType,
      size: Number(m.size),
      status: m.status,
      url: m.url,
      uploadedById: m.uploadedById,
      createdAt: m.createdAt,
    };
  }

  /**
   * Creates the media row only if it fits the workspace quota. The per-workspace advisory lock makes
   * check and insert atomic, so concurrent uploads cannot both claim the same free space.
   */
  private reserve(data: Prisma.MediaUncheckedCreateInput) {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${data.workspaceId}))`;
        const agg = await tx.media.aggregate({
          where: {
            workspaceId: data.workspaceId,
            status: { in: ['READY', 'PENDING'] },
          },
          _sum: { size: true },
        });
        const used = Number(agg._sum.size ?? 0);
        if (used + Number(data.size) > workspaceLimitBytes()) {
          throw new PayloadTooLargeException(
            'Workspace storage quota exceeded',
          );
        }
        return tx.media.create({ data });
        // Uploads to one workspace queue on the lock, so allow more than the 2s default to get a turn.
      },
      { maxWait: 15_000, timeout: 15_000 },
    );
  }

  /** Lazily drops PENDING/FAILED rows older than 1h (and their objects) for this workspace. */
  private async cleanupStale(workspaceId: string) {
    if (!this.storage.isConfigured()) return;
    const stale = await this.prisma.media.findMany({
      where: {
        workspaceId,
        status: { in: ['PENDING', 'FAILED'] },
        createdAt: { lt: new Date(Date.now() - PENDING_TTL_MS) },
      },
      select: { id: true, storageKey: true },
      take: 50,
    });
    for (const s of stale) {
      try {
        if (s.storageKey) await this.storage.delete(s.storageKey);
        await this.prisma.media.deleteMany({
          where: { id: s.id, workspaceId },
        });
      } catch (e) {
        this.logger.warn(
          `Stale media cleanup failed for ${s.id}: ${(e as Error).message}`,
        );
      }
    }
  }

  async upload(
    workspaceId: string,
    userId: string,
    file: Express.Multer.File | undefined,
  ) {
    if (!file)
      throw new BadRequestException('Multipart field "file" is required');
    this.requireStorage();
    this.assertMime(file.mimetype);
    if (file.size > maxUploadBytes())
      throw new PayloadTooLargeException('File too large');
    const key = this.buildKey(workspaceId, file.originalname);
    const pending = await this.reserve({
      workspaceId,
      storageKey: key,
      filename: sanitizeFilename(file.originalname),
      mimeType: file.mimetype,
      size: file.size,
      status: 'PENDING',
      uploadedById: userId,
    });
    const release = () =>
      this.prisma.media.deleteMany({
        where: { id: pending.id, workspaceId },
      });
    try {
      await this.storage.put(key, file.buffer, file.mimetype);
    } catch (e) {
      await release();
      this.logger.error(`Upload to storage failed: ${(e as Error).message}`);
      throw new BadGatewayException('Failed to store file');
    }
    try {
      const row = await this.prisma.media.update({
        where: { id: pending.id },
        data: { status: 'READY' },
      });
      return this.present(row);
    } catch (e) {
      await this.storage.delete(key).catch(() => undefined);
      await release().catch(() => undefined);
      throw e;
    }
  }

  async createUploadUrl(
    workspaceId: string,
    userId: string,
    dto: { filename: string; mimeType: string; size: number },
  ) {
    this.requireStorage();
    this.assertMime(dto.mimeType);
    if (dto.size > maxPresignedBytes())
      throw new PayloadTooLargeException('File too large');
    await this.cleanupStale(workspaceId);

    const key = this.buildKey(workspaceId, dto.filename);
    const row = await this.reserve({
      workspaceId,
      storageKey: key,
      filename: sanitizeFilename(dto.filename),
      mimeType: dto.mimeType.toLowerCase(),
      size: dto.size,
      status: 'PENDING',
      uploadedById: userId,
    });
    const uploadUrl = await this.storage.getSignedUploadUrl(
      key,
      row.mimeType,
      UPLOAD_TTL,
    );
    return {
      media: this.present(row),
      uploadUrl,
      method: 'PUT',
      headers: { 'Content-Type': row.mimeType },
      expiresIn: UPLOAD_TTL,
    };
  }

  async complete(id: string, workspaceId: string) {
    this.requireStorage();
    const row = await this.prisma.media.findFirst({
      where: { id, workspaceId },
    });
    if (!row || !row.storageKey)
      throw new NotFoundException('Media item not found');
    if (row.status === 'READY') return this.present(row);
    if (row.status !== 'PENDING')
      throw new BadRequestException(
        `Upload is ${row.status}; start a new upload`,
      );

    let head: Awaited<ReturnType<StorageService['head']>>;
    try {
      head = await this.storage.head(row.storageKey);
    } catch {
      throw new BadGatewayException('Could not verify uploaded object');
    }
    if (!head)
      throw new BadRequestException('Object has not been uploaded yet');
    if (head.size !== Number(row.size)) {
      await this.storage.delete(row.storageKey).catch(() => undefined);
      await this.prisma.media.updateMany({
        where: { id, workspaceId },
        data: { status: 'FAILED' },
      });
      throw new BadRequestException(
        `Uploaded size (${head.size}) does not match declared size (${row.size})`,
      );
    }
    await this.prisma.media.updateMany({
      where: { id, workspaceId },
      data: { status: 'READY' },
    });
    return this.present({ ...row, status: 'READY' });
  }

  async findAll(
    workspaceId: string,
    q: { page?: number; pageSize?: number; type?: string },
  ) {
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 20;
    await this.cleanupStale(workspaceId);
    const where: Prisma.MediaWhereInput = { workspaceId, status: 'READY' };
    switch (q.type) {
      case 'image':
        where.mimeType = { startsWith: 'image/' };
        break;
      case 'video':
        where.mimeType = { startsWith: 'video/' };
        break;
      case 'document':
        where.OR = [
          { mimeType: { startsWith: 'application/' } },
          { mimeType: { startsWith: 'text/' } },
        ];
        break;
      case 'other':
        where.NOT = [
          { mimeType: { startsWith: 'image/' } },
          { mimeType: { startsWith: 'video/' } },
          { mimeType: { startsWith: 'application/' } },
          { mimeType: { startsWith: 'text/' } },
        ];
        break;
    }
    const [rows, total] = await Promise.all([
      this.prisma.media.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.media.count({ where }),
    ]);
    const items = await Promise.all(
      rows.map(async (r) => ({
        ...this.present(r),
        downloadUrl: await this.signed(r),
      })),
    );
    return { items, total, page, pageSize };
  }

  private async signed(r: MediaRow): Promise<string | null> {
    if (!r.storageKey || !this.storage.isConfigured()) return r.url;
    return this.storage.getSignedDownloadUrl(
      r.storageKey,
      DOWNLOAD_TTL,
      r.filename,
    );
  }

  async getStorageStats(workspaceId: string) {
    const groups = await this.prisma.media.groupBy({
      by: ['mimeType'],
      where: { workspaceId, status: { in: ['READY', 'PENDING'] } },
      _sum: { size: true },
      _count: { _all: true },
    });
    const breakdown = { image: 0, video: 0, document: 0, other: 0 };
    let totalBytes = 0;
    let count = 0;
    for (const g of groups) {
      const bytes = Number(g._sum.size ?? 0);
      breakdown[typeBucket(g.mimeType)] += bytes;
      totalBytes += bytes;
      count += g._count._all;
    }
    const limitBytes = workspaceLimitBytes();
    return {
      totalBytes,
      count,
      breakdown,
      limitBytes,
      remainingBytes: Math.max(0, limitBytes - totalBytes),
    };
  }

  async findOne(id: string, workspaceId: string) {
    const row = await this.prisma.media.findFirst({
      where: { id, workspaceId },
    });
    if (!row) throw new NotFoundException('Media item not found');
    let downloadUrl: string | null = row.url;
    if (row.storageKey && row.status === 'READY') {
      this.requireStorage();
      downloadUrl = await this.storage.getSignedDownloadUrl(
        row.storageKey,
        DOWNLOAD_TTL,
        row.filename,
      );
    }
    return {
      ...this.present(row),
      downloadUrl,
      downloadUrlExpiresIn: row.storageKey ? DOWNLOAD_TTL : null,
    };
  }

  async remove(id: string, workspaceId: string) {
    const row = await this.prisma.media.findFirst({
      where: { id, workspaceId },
    });
    if (!row) throw new NotFoundException('Media item not found');
    const used = await this.prisma.lesson.findMany({
      where: { mediaId: id },
      select: { title: true },
      take: 3,
    });
    if (used.length)
      throw new ConflictException(
        `This file is used by ${used.map((l) => `"${l.title}"`).join(', ')}. Remove it from the lesson first.`,
      );
    if (row.storageKey) {
      try {
        this.requireStorage();
        await this.storage.delete(row.storageKey);
      } catch (e) {
        if (e instanceof ServiceUnavailableException) throw e;
        this.logger.error(
          `Object delete failed for ${id}: ${(e as Error).message}`,
        );
        throw new BadGatewayException(
          'Failed to delete the stored object; the media item was kept',
        );
      }
    }
    await this.prisma.media.deleteMany({ where: { id, workspaceId } });
    return { deleted: true, id };
  }
}
