/** Mirrors the API's allowed upload types and default size cap (MEDIA_MAX_BYTES, 100 MB). */
export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024

export const ALLOWED_MIME = [
  "image/png", "image/jpeg", "image/gif", "image/webp", "image/avif", "image/svg+xml",
  "video/mp4", "video/webm", "application/pdf",
  "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint", "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/plain", "text/csv", "text/markdown",
]

export const ACCEPT_ATTR = ".png,.jpg,.jpeg,.gif,.webp,.avif,.svg,.mp4,.webm,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.md"

/** Returns an error message, or null when the file may be uploaded. */
export function validateMediaFile(file: { name: string; type: string; size: number }): string | null {
  if (file.size === 0) return `${file.name} is empty.`
  if (file.size > MAX_UPLOAD_BYTES) return `${file.name} is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`
  const mdByName = file.type === "" && /\.md$/i.test(file.name)
  if (!ALLOWED_MIME.includes(file.type) && !mdByName) return `${file.name}: this file type is not allowed.`
  return null
}
