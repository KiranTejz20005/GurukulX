import { File as FileIcon, FileText, Film, Image as ImageIcon } from "lucide-react"

export function MediaTypeIcon({ mime, className }: { mime: string; className?: string }) {
  if (mime.startsWith("video/")) return <Film className={className} aria-hidden />
  if (mime.startsWith("image/")) return <ImageIcon className={className} aria-hidden />
  if (mime.includes("pdf") || mime.startsWith("text/")) return <FileText className={className} aria-hidden />
  return <FileIcon className={className} aria-hidden />
}
