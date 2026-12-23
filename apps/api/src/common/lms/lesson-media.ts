import type { StorageService } from '../../storage/storage.service';

/**
 * Long enough to watch a long video without the link expiring mid-way (the browser keeps requesting ranges
 * from the same URL); the player asks for a new one if it does.
 */
export const LESSON_MEDIA_TTL = 4 * 3600;

export const mediaSelect = {
  select: {
    id: true,
    filename: true,
    mimeType: true,
    size: true,
    status: true,
    storageKey: true,
    url: true,
  },
} as const;

interface StoredMedia {
  id: string;
  filename: string;
  mimeType: string;
  size: bigint;
  status: string;
  storageKey: string | null;
  url: string | null;
}

/** What a learner receives: a temporary link, never the storage key. `url` is null when it cannot be served. */
export async function lessonMedia(
  storage: StorageService,
  m: StoredMedia | null,
) {
  if (!m || m.status !== 'READY') return null;
  const url =
    m.storageKey && storage.isConfigured()
      ? await storage.getSignedDownloadUrl(
          m.storageKey,
          LESSON_MEDIA_TTL,
          m.filename,
        )
      : m.url;
  return {
    id: m.id,
    filename: m.filename,
    mimeType: m.mimeType,
    size: Number(m.size),
    url,
  };
}
