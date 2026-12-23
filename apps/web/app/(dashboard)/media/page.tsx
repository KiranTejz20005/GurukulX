"use client"

import * as React from "react"
import { Image as ImageIcon, Trash2, Upload } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, type MediaItem } from "@/lib/api"
import { errorMessage } from "@/lib/http"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ConfirmDialog, EmptyState, ErrorState, FormError, ListSkeleton, PageHeader, formatBytes, formatDate, useRole } from "@/components/page/kit"
import { MediaTypeIcon } from "@/components/builder/MediaTypeIcon"
import { ACCEPT_ATTR, validateMediaFile, withKnownType } from "@/components/page/media-validation"

const FILTERS = [["all", "All"], ["image", "Images"], ["video", "Videos"], ["document", "Documents"], ["other", "Other"]] as const

interface UploadState { id: number; name: string; pct: number; error?: string; done?: boolean }

export default function MediaPage() {
  const qc = useQueryClient()
  const { isStaff } = useRole()
  const [filter, setFilter] = React.useState<string>("all")
  const [page, setPage] = React.useState(1)
  const [uploads, setUploads] = React.useState<UploadState[]>([])
  const [validation, setValidation] = React.useState<string[]>([])
  const [preview, setPreview] = React.useState<MediaItem | null>(null)
  const [toDelete, setToDelete] = React.useState<MediaItem | null>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)

  const storage = useQuery({ queryKey: ["media", "storage"], queryFn: api.media.getStorage })
  const list = useQuery({ queryKey: ["media", "list", filter, page], queryFn: () => api.media.findAll(filter, page, 24) })
  const items = list.data?.items ?? []
  const totalPages = Math.max(1, Math.ceil((list.data?.total ?? 0) / (list.data?.pageSize ?? 24)))

  // Deleting the last file of the last page leaves that page empty.
  if (list.data && page > totalPages) setPage(totalPages)

  const refresh = () => void qc.invalidateQueries({ queryKey: ["media"] })
  const del = useMutation({ mutationFn: (m: MediaItem) => api.media.delete(m.id), onSuccess: () => { setToDelete(null); refresh() } })

  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      for (const [i, file] of files.entries()) {
        const patch = (p: Partial<UploadState>) => setUploads((u) => u.map((x) => (x.id === i ? { ...x, ...p } : x)))
        try {
          await api.media.upload(file, (pct) => patch({ pct }))
          patch({ pct: 100, done: true })
        } catch (e) {
          patch({ error: errorMessage(e, "Upload failed.") })
        }
      }
    },
    onSettled: refresh,
  })

  const onFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return
    const valid: File[] = []
    const problems: string[] = []
    for (const f of Array.from(fileList)) {
      const problem = validateMediaFile(f)
      if (problem) problems.push(problem)
      else valid.push(withKnownType(f))
    }
    setValidation(problems)
    if (valid.length) {
      setUploads(valid.map((f, id) => ({ id, name: f.name, pct: 0 })))
      upload.mutate(valid)
    }
    if (inputRef.current) inputRef.current.value = ""
  }

  const used = storage.data?.totalBytes ?? 0
  const limit = storage.data?.limitBytes ?? 0

  return (
    <div>
      <PageHeader
        title="Media library"
        description="Images, videos and documents for your courses."
        actions={isStaff ? (
          <>
            <input ref={inputRef} id="media-file" type="file" multiple aria-label="Files to upload" accept={ACCEPT_ATTR} className="hidden" onChange={(e) => onFiles(e.target.files)} />
            <Button onClick={() => inputRef.current?.click()} disabled={upload.isPending}><Upload aria-hidden /> {upload.isPending ? "Uploading..." : "Upload files"}</Button>
          </>
        ) : null}
      />

      <section aria-label="Storage usage" className="mb-6 rounded-xl border border-border bg-card p-4">
        {storage.isError ? <ErrorState error={storage.error} onRetry={() => void storage.refetch()} /> : (
          <>
            <div className="mb-2 flex justify-between text-sm"><span>{storage.isLoading ? "Loading storage..." : `${formatBytes(used)} used`}</span>{limit ? <span className="text-muted-foreground">of {formatBytes(limit)}</span> : null}</div>
            <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Storage used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={limit ? Math.min(100, Math.round((used / limit) * 100)) : 0}><div className="h-full bg-primary" style={{ width: `${limit ? Math.min(100, (used / limit) * 100) : 0}%` }} /></div>
          </>
        )}
      </section>

      {validation.length ? <ul role="alert" className="mb-4 space-y-1 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{validation.map((v) => <li key={v}>{v}</li>)}</ul> : null}
      {uploads.length ? (
        <ul aria-label="Uploads" className="mb-4 space-y-2">
          {uploads.map((u) => (
            <li key={u.id} className="rounded-lg border border-border bg-card p-3 text-sm">
              <div className="mb-1 flex justify-between gap-3"><span className="min-w-0 truncate">{u.name}</span><span className={u.error ? "text-destructive" : "text-muted-foreground"}>{u.error ?? (u.done ? "Uploaded" : `${u.pct}%`)}</span></div>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={`Upload progress for ${u.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={u.pct}><div className={`h-full ${u.error ? "bg-destructive" : "bg-primary"}`} style={{ width: `${u.pct}%` }} /></div>
            </li>
          ))}
        </ul>
      ) : null}

      <div role="group" aria-label="Filter by type" className="mb-4 flex flex-wrap gap-2">
        {FILTERS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={filter === id} onClick={() => { setFilter(id); setPage(1) }} className={`min-h-10 rounded-full border px-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${filter === id ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}>{label}</button>
        ))}
      </div>

      {list.isLoading ? <ListSkeleton rows={3} label="Loading media" /> : list.isError ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : items.length === 0 ? (
        filter !== "all" ? <EmptyState icon={<ImageIcon className="h-8 w-8" />} title="No files of this kind" description="Choose another filter to see the rest of the library." /> :
        <EmptyState icon={<ImageIcon className="h-8 w-8" />} title="No media yet" description={isStaff ? "Upload images, videos or documents to use in your courses." : "Nothing has been uploaded yet."} />
      ) : (
        <>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {items.map((m) => (
              <li key={m.id} className="overflow-hidden rounded-xl border border-border bg-card">
                <button type="button" onClick={() => setPreview(m)} aria-label={`Preview ${m.filename}`} className="flex h-32 w-full items-center justify-center bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {m.mimeType.startsWith("image/") && m.downloadUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={m.downloadUrl} alt="" className="h-full w-full object-cover" />
                  ) : <MediaTypeIcon mime={m.mimeType} className="h-10 w-10 text-muted-foreground" />}
                </button>
                <div className="flex items-start justify-between gap-2 p-3">
                  <div className="min-w-0"><p className="truncate text-sm font-medium" title={m.filename}>{m.filename}</p><p className="text-xs text-muted-foreground">{formatBytes(m.size)} - {formatDate(m.createdAt)}</p></div>
                  {isStaff ? <button type="button" aria-label={`Delete ${m.filename}`} onClick={() => { del.reset(); setToDelete(m) }} className="flex h-10 w-10 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Trash2 className="h-4 w-4" aria-hidden /></button> : null}
                </div>
              </li>
            ))}
          </ul>
          {totalPages > 1 ? (
            <nav aria-label="Pagination" className="mt-6 flex items-center justify-center gap-3 text-sm">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
              <span>Page {page} of {totalPages}</span>
              <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</Button>
            </nav>
          ) : null}
        </>
      )}

      <PreviewDialog media={preview} onClose={() => setPreview(null)} />
      <ConfirmDialog open={toDelete !== null} onOpenChange={(o) => !o && setToDelete(null)} title={`Delete "${toDelete?.filename ?? ""}"?`} description="The file is removed from storage permanently. A file that is attached to a lesson cannot be deleted." pending={del.isPending} error={del.error} onConfirm={() => toDelete && del.mutate(toDelete)} />
      <FormError error={upload.error} />
    </div>
  )
}

/** Fetches a fresh signed URL when opened (list URLs expire after ~5 minutes). */
function PreviewDialog({ media, onClose }: { media: MediaItem | null; onClose: () => void }) {
  const q = useQuery({ queryKey: ["media", "one", media?.id], queryFn: () => api.media.getOne(media!.id), enabled: media !== null, staleTime: 0 })
  const url = q.data?.downloadUrl
  return (
    <Dialog open={media !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader><DialogTitle className="truncate">{media?.filename}</DialogTitle><DialogDescription>{media ? `${media.mimeType} - ${formatBytes(media.size)}` : ""}</DialogDescription></DialogHeader>
        {q.isLoading ? <ListSkeleton rows={1} label="Loading preview" /> : q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : url && media ? (
          <div className="space-y-3">
            {media.mimeType.startsWith("image/") ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={url} alt={media.filename} className="max-h-[60vh] w-full object-contain" />
            ) : media.mimeType.startsWith("video/") ? (
              <video src={url} controls className="max-h-[60vh] w-full" />
            ) : <p className="text-sm text-muted-foreground">No inline preview for this file type.</p>}
            <a href={url} target="_blank" rel="noreferrer" className="text-sm font-medium text-primary hover:underline">Open or download</a>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
