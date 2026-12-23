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
export const VIDEO_ACCEPT_ATTR = ".mp4,.webm"

const isUntypedMarkdown = (file: { name: string; type: string }) => file.type === "" && /\.md$/i.test(file.name)

/** Browsers often know no type for .md files. They would be sent as application/octet-stream, which the API refuses. */
export function withKnownType(file: File): File {
  return isUntypedMarkdown(file) ? new File([file], file.name, { type: "text/markdown", lastModified: file.lastModified }) : file
}

/** Returns an error message, or null when the file may be uploaded. */
export function validateMediaFile(file: { name: string; type: string; size: number }, { videoOnly = false } = {}): string | null {
  if (file.size === 0) return `${file.name} is empty.`
  if (file.size > MAX_UPLOAD_BYTES) return `${file.name} is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`
  if (!ALLOWED_MIME.includes(file.type) && !isUntypedMarkdown(file)) return `${file.name}: this file type is not allowed.`
  if (videoOnly && !file.type.startsWith("video/")) return `${file.name} is not a video. Choose an MP4 or WebM file.`
  return null
}
