"use client"

import * as React from "react"
import { Paperclip, Upload } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { EmptyState, FormError, QueryState, formatBytes, formatDate } from "@/components/page/kit"
import { ACCEPT_ATTR, VIDEO_ACCEPT_ATTR, validateMediaFile, withKnownType } from "@/components/page/media-validation"
import type { AttachedFile } from "./lesson-draft"
import { MediaTypeIcon } from "./MediaTypeIcon"

const PAGE_SIZE = 10
const FILTERS = [["all", "All files"], ["image", "Images"], ["video", "Videos"], ["document", "Documents"], ["other", "Other"]] as const

/** The media library file of a lesson: the video of a video lesson, an attachment on any other. */
export function LessonFile({ file, onChange, videoOnly, readOnly }: { file: AttachedFile | null; onChange: (f: AttachedFile | null) => void; videoOnly: boolean; readOnly?: boolean }) {
  const [open, setOpen] = React.useState(false)
  const chooseRef = React.useRef<HTMLButtonElement>(null)
  const headingId = React.useId()
  const wrongType = videoOnly && file !== null && !file.mimeType.startsWith("video/")

  return (
    <section aria-labelledby={headingId} className="space-y-2">
      <h3 id={headingId} className="text-sm font-medium">{videoOnly ? "Video file" : "Attached file"}</h3>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border p-3">
        {file ? (
          <p className="flex min-w-0 flex-1 basis-48 items-center gap-2 text-sm">
            <MediaTypeIcon mime={file.mimeType} className="h-5 w-5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 break-words [overflow-wrap:anywhere]">{file.filename}</span>
          </p>
        ) : (
          <p className="flex min-w-0 flex-1 basis-48 items-center gap-2 text-sm text-muted-foreground"><Paperclip className="h-5 w-5 shrink-0" aria-hidden /> No file attached.</p>
        )}
        {readOnly ? null : (
          <div className="flex gap-2">
            <Button ref={chooseRef} type="button" variant="outline" onClick={() => setOpen(true)}>{file ? "Replace file" : "Choose file"}</Button>
            {file ? <Button type="button" variant="ghost" onClick={() => { onChange(null); chooseRef.current?.focus() }}>Remove file</Button> : null}
          </div>
        )}
      </div>
      {wrongType ? <p className="text-sm text-destructive">This file is not a video. Replace it or remove it before you save.</p> : null}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto [&>*]:min-w-0" onCloseAutoFocus={(e) => { e.preventDefault(); chooseRef.current?.focus() }}>
          <DialogHeader>
            <DialogTitle>{videoOnly ? "Choose a video" : "Choose a file"}</DialogTitle>
            <DialogDescription>Pick a file from the media library or upload a new one.</DialogDescription>
          </DialogHeader>
          <MediaPicker videoOnly={videoOnly} currentId={file?.id} onPick={(f) => { onChange(f); setOpen(false) }} />
        </DialogContent>
      </Dialog>
    </section>
  )
}

function MediaPicker({ videoOnly, currentId, onPick }: { videoOnly: boolean; currentId?: string; onPick: (f: AttachedFile) => void }) {
  const qc = useQueryClient()
  const inputRef = React.useRef<HTMLInputElement>(null)
  const filterId = React.useId()
  const [filter, setFilter] = React.useState<string>("all")
  const [page, setPage] = React.useState(1)
  const [problem, setProblem] = React.useState<string | null>(null)
  const [progress, setProgress] = React.useState<{ name: string; pct: number } | null>(null)
  const type = videoOnly ? "video" : filter

  const list = useQuery({ queryKey: ["media", "list", type, page, PAGE_SIZE], queryFn: () => api.media.findAll(type, page, PAGE_SIZE) })
  const items = list.data?.items ?? []
  const totalPages = Math.max(1, Math.ceil((list.data?.total ?? 0) / PAGE_SIZE))

  const upload = useMutation({
    mutationFn: (file: File) => api.media.upload(file, (pct) => setProgress({ name: file.name, pct })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["media"] }),
    onSettled: () => setProgress(null),
  })

  const onFile = (file: File | undefined) => {
    if (inputRef.current) inputRef.current.value = ""
    if (!file || upload.isPending) return
    const found = validateMediaFile(file, { videoOnly })
    setProblem(found)
    upload.reset()
    if (found) return
    setProgress({ name: file.name, pct: 0 })
    // This callback is skipped when the dialog was closed in the meantime, so a late upload never attaches itself.
    upload.mutate(withKnownType(file), { onSuccess: (m) => onPick({ id: m.id, filename: m.filename, mimeType: m.mimeType }) })
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        {videoOnly ? <p className="text-sm text-muted-foreground">Only video files are listed.</p> : (
          <div className="space-y-1.5">
            <label htmlFor={filterId} className="text-sm font-medium">Show</label>
            <select id={filterId} value={filter} onChange={(e) => { setFilter(e.target.value); setPage(1) }} className="block min-h-10 rounded-lg border border-border bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {FILTERS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </div>
        )}
        <input ref={inputRef} type="file" aria-label="File to upload" accept={videoOnly ? VIDEO_ACCEPT_ATTR : ACCEPT_ATTR} className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
        <Button type="button" onClick={() => inputRef.current?.click()} disabled={upload.isPending} aria-busy={upload.isPending}><Upload aria-hidden /> {upload.isPending ? "Uploading..." : "Upload file"}</Button>
      </div>

      {problem ? <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{problem}</p> : null}
      <FormError error={upload.error} />
      {progress ? (
        <div className="space-y-1.5 text-sm">
          <div className="flex justify-between gap-3"><span className="min-w-0 truncate">{progress.name}</span><span>{progress.pct}%</span></div>
          <div role="progressbar" aria-label={`Upload progress for ${progress.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.pct} className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary" style={{ width: `${progress.pct}%` }} /></div>
          <p className="text-xs text-muted-foreground">The file is attached when the upload finishes. If you close this window, it only goes to the media library.</p>
        </div>
      ) : null}

      <QueryState
        query={list}
        isEmpty={items.length === 0}
        empty={<EmptyState title={videoOnly || filter !== "all" ? "No files of this kind" : "No files yet"} description="Upload a file to use it in this lesson." />}
      >
        <ul aria-label="Media library files" className="space-y-1">
          {items.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                aria-label={`Attach ${m.filename}`}
                aria-current={m.id === currentId ? "true" : undefined}
                onClick={() => onPick({ id: m.id, filename: m.filename, mimeType: m.mimeType })}
                className={`flex min-h-12 w-full items-center gap-3 rounded-lg border px-3 py-2 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${m.id === currentId ? "border-primary bg-primary/10" : "border-border"}`}
              >
                <MediaTypeIcon mime={m.mimeType} className="h-5 w-5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium" title={m.filename}>{m.filename}</span>
                  <span className="block text-xs text-muted-foreground">{formatBytes(m.size)}, {formatDate(m.createdAt)}{m.id === currentId ? ", attached now" : ""}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        {totalPages > 1 ? (
          <nav aria-label="File pages" className="mt-4 flex items-center justify-center gap-3 text-sm">
            <Button type="button" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
            <span>Page {page} of {totalPages}</span>
            <Button type="button" variant="outline" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</Button>
          </nav>
        ) : null}
      </QueryState>
    </div>
  )
}
