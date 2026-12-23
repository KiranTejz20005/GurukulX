"use client"

import * as React from "react"
import { Download, ExternalLink, FileText } from "lucide-react"
import { useMutation } from "@tanstack/react-query"
import type { LessonMedia } from "@/lib/api"
import { videoSource } from "@/lib/video"
import { Button } from "@/components/ui/button"
import { FormError, formatBytes } from "@/components/page/kit"

/** Loads the lesson again and returns its file with a new temporary address. Rejects when that fails. */
export type RefreshMedia = () => Promise<LessonMedia | null | undefined>

const linkClass = "inline-flex min-h-10 items-center gap-2 text-sm font-medium underline underline-offset-4 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"

/**
 * Keeps the address a file was opened with. Every refetch of a lesson returns a newly signed address, and
 * following it would restart a playing video, so the address changes only when the learner retries.
 */
function useMediaUrl(media: LessonMedia, onRefresh?: RefreshMedia) {
  const [held, setHeld] = React.useState<string | null>(media.url ?? null)
  const [failed, setFailed] = React.useState(false)
  const [retried, setRetried] = React.useState(false)
  const refresh = useMutation({
    mutationFn: async () => (onRefresh ? await onRefresh() : media),
    onSuccess: (fresh) => { setRetried(true); setHeld(fresh?.url ?? null); setFailed(false) },
  })
  return {
    url: failed ? null : (held ?? media.url ?? null),
    onError: () => setFailed(true),
    onLoaded: () => setRetried(false),
    failure: <MediaFailure retried={retried} canRetry={Boolean(onRefresh)} pending={refresh.isPending} error={refresh.error} onRetry={() => refresh.mutate()} />,
  }
}

function MediaFailure({ retried, canRetry, pending, error, onRetry }: { retried: boolean; canRetry: boolean; pending: boolean; error: unknown; onRetry: () => void }) {
  const retry = canRetry && !retried
  return (
    <div className="space-y-3 rounded-xl border border-border bg-muted/40 p-5 text-sm">
      <p role="alert">{retried ? "This file still cannot be shown. Ask your instructor to check it." : "This file could not be shown. Its link may have expired."}</p>
      {retry ? <Button type="button" variant="outline" onClick={onRetry} disabled={pending} aria-busy={pending}>{pending ? "Loading..." : "Try again"}</Button> : null}
      <FormError error={error} />
    </div>
  )
}

function UploadedVideo({ media, title, onRefresh }: { media: LessonMedia; title: string; onRefresh?: RefreshMedia }) {
  const { url, onError, onLoaded, failure } = useMediaUrl(media, onRefresh)
  const position = React.useRef(0)
  if (!url) return failure
  return (
    <video
      controls
      preload="metadata"
      src={url}
      aria-label={title}
      className="aspect-video w-full rounded-xl bg-black"
      onError={(e) => { position.current = e.currentTarget.currentTime; onError() }}
      onLoadedMetadata={(e) => { if (position.current) e.currentTarget.currentTime = position.current }}
      onLoadedData={onLoaded}
    />
  )
}

function UploadedImage({ media, onRefresh }: { media: LessonMedia; onRefresh?: RefreshMedia }) {
  const { url, onError, onLoaded, failure } = useMediaUrl(media, onRefresh)
  if (!url) return failure
  // Temporary signed addresses on the storage host cannot go through next/image.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt={media.filename} onError={onError} onLoad={onLoaded} className="max-h-[32rem] max-w-full rounded-xl" />
}

function PdfPreview({ media }: { media: LessonMedia }) {
  const [url] = React.useState(media.url)
  // Phones do not show PDFs inside a page; they get the link below only.
  return url ? <iframe src={url} title={media.filename} className="hidden h-[70vh] w-full rounded-xl border border-border bg-muted md:block" /> : null
}

/** The video of a VIDEO lesson: an uploaded file first, otherwise the author's video address. */
export function LessonVideo({ media, videoUrl, title, onRefresh }: { media?: LessonMedia | null; videoUrl?: string | null; title: string; onRefresh?: RefreshMedia }) {
  if (media) return <UploadedVideo key={media.id} media={media} title={title} onRefresh={onRefresh} />
  const source = videoSource(videoUrl)
  if (!source) return <p className="rounded-xl border border-border bg-muted/40 p-5 text-sm">This lesson has no video yet.</p>
  if (source.kind === "embed") {
    return (
      <div>
        <iframe
          src={source.src}
          title={`${title} (${source.provider} video)`}
          className="aspect-video w-full rounded-xl bg-black"
          allow="encrypted-media; fullscreen; picture-in-picture"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
        <a href={videoUrl!.trim()} target="_blank" rel="noopener noreferrer" className={linkClass}><ExternalLink className="h-4 w-4" aria-hidden /> Open on {source.provider}</a>
      </div>
    )
  }
  if (source.kind === "file") return <LinkedVideo key={source.src} src={source.src} title={title} />
  return <a href={source.src} target="_blank" rel="noopener noreferrer" className={linkClass}><ExternalLink className="h-4 w-4" aria-hidden /> Open the video in a new tab</a>
}

function LinkedVideo({ src, title }: { src: string; title: string }) {
  const [failed, setFailed] = React.useState(false)
  if (!failed) return <video controls preload="metadata" src={src} aria-label={title} onError={() => setFailed(true)} className="aspect-video w-full rounded-xl bg-black" />
  return (
    <div role="alert" className="rounded-xl border border-border bg-muted/40 p-5 text-sm">
      <p>This video cannot be played here.</p>
      <a href={src} target="_blank" rel="noopener noreferrer" className={linkClass}><ExternalLink className="h-4 w-4" aria-hidden /> Open the video in a new tab</a>
    </div>
  )
}

/** A file attached to a lesson that is not a video lesson. */
export function LessonAttachment({ media, onRefresh }: { media: LessonMedia; onRefresh?: RefreshMedia }) {
  const image = media.mimeType.startsWith("image/")
  const video = media.mimeType.startsWith("video/")
  const pdf = media.mimeType === "application/pdf"
  const size = media.size ? ` (${formatBytes(media.size)})` : ""
  return (
    <section aria-label="Attachment" className="space-y-2">
      {image ? <UploadedImage key={media.id} media={media} onRefresh={onRefresh} /> : null}
      {video ? <UploadedVideo key={media.id} media={media} title={media.filename} onRefresh={onRefresh} /> : null}
      {pdf ? <PdfPreview key={media.id} media={media} /> : null}
      {media.url ? (
        <a href={media.url} target="_blank" rel="noopener noreferrer" className={`${linkClass} max-w-full`}>
          {image || pdf || video ? <ExternalLink className="h-4 w-4 shrink-0" aria-hidden /> : <Download className="h-4 w-4 shrink-0" aria-hidden />}
          <span className="min-w-0 break-words [overflow-wrap:anywhere]">{image || pdf || video ? "Open" : "Download"} {media.filename}{size}</span>
        </a>
      ) : image || video ? null : (
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><FileText className="h-4 w-4 shrink-0" aria-hidden /> <span className="min-w-0 [overflow-wrap:anywhere]">{media.filename}{size} is not available right now.</span></p>
      )}
    </section>
  )
}
