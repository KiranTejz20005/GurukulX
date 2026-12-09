"use client"

import * as React from "react"
import Link from "next/link"
import { useParams, useRouter } from "next/navigation"
import { Trash2 } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, type ForumPost } from "@/lib/api"
import { useAuth } from "@/hooks/useAuth"
import { ConfirmDialog, EmptyState, FormError, PageHeader, QueryState, SubmitButton, formatDate, inputClass, useRole } from "@/components/page/kit"

export default function ForumPage() {
  const { forumId } = useParams<{ forumId: string }>()
  const qc = useQueryClient()
  const router = useRouter()
  const { user } = useAuth()
  const { isStaff } = useRole()
  const [content, setContent] = React.useState("")
  const [replyTo, setReplyTo] = React.useState<string | null>(null)
  const [replyText, setReplyText] = React.useState("")
  const [toDelete, setToDelete] = React.useState<ForumPost | null>(null)
  const [confirmForum, setConfirmForum] = React.useState(false)
  const query = useQuery({ queryKey: ["forum", forumId], queryFn: () => api.forums.getOne(forumId) })
  const forum = query.data
  const posts = forum?.posts ?? []
  const refresh = () => void qc.invalidateQueries({ queryKey: ["forum", forumId] })

  const post = useMutation({ mutationFn: () => api.forums.createPost(forumId, content.trim()), onSuccess: () => { setContent(""); refresh() } })
  const reply = useMutation({ mutationFn: (parentId: string) => api.forums.createPost(forumId, replyText.trim(), parentId), onSuccess: () => { setReplyTo(null); setReplyText(""); refresh() } })
  const delPost = useMutation({ mutationFn: (p: ForumPost) => api.forums.deletePost(p.id), onSuccess: () => { setToDelete(null); refresh() } })
  const delForum = useMutation({ mutationFn: () => api.forums.delete(forumId), onSuccess: () => { void qc.invalidateQueries({ queryKey: ["forums"] }); router.push("/community") } })

  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/community" className="mb-4 inline-block text-xs font-medium text-muted-foreground hover:text-foreground">Back to community</Link>
      <QueryState query={query}>
        {forum ? (
          <>
            <PageHeader title={forum.title} description={forum.description} actions={isStaff ? <button type="button" onClick={() => setConfirmForum(true)} className="rounded-lg border border-destructive/40 px-3 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/10">Delete forum</button> : null} />
            <form className="mb-6 space-y-3" onSubmit={(e) => { e.preventDefault(); if (content.trim() && !post.isPending) post.mutate() }}>
              <label htmlFor="post-content" className="text-sm font-medium">Write a post</label>
              <textarea id="post-content" rows={3} maxLength={5000} className={inputClass} value={content} onChange={(e) => setContent(e.target.value)} placeholder="Share a question or thought..." />
              <FormError error={post.error} />
              <SubmitButton pending={post.isPending} pendingLabel="Posting..." disabled={!content.trim()}>Post</SubmitButton>
            </form>
            {posts.length === 0 ? <EmptyState title="No posts yet" description="Be the first to start the conversation." /> : (
              <ul className="space-y-3" aria-label="Posts">
                {posts.map((p) => (
                  <li key={p.id} className="rounded-xl border border-border bg-card p-4">
                    <PostBody p={p} canDelete={isStaff || p.userId === user?.id} onDelete={() => setToDelete(p)} />
                    {(p.replies ?? []).length ? (
                      <ul aria-label={`Replies to ${p.user?.name || "member"}`} className="mt-3 space-y-2 border-l border-border pl-4">
                        {(p.replies ?? []).map((r) => (
                          <li key={r.id}><PostBody p={r} canDelete={isStaff || r.userId === user?.id} onDelete={() => setToDelete(r)} /></li>
                        ))}
                      </ul>
                    ) : null}
                    {replyTo === p.id ? (
                      <form className="mt-3 space-y-2" onSubmit={(e) => { e.preventDefault(); if (replyText.trim() && !reply.isPending) reply.mutate(p.id) }}>
                        <label htmlFor={`reply-${p.id}`} className="sr-only">Your reply</label>
                        <textarea id={`reply-${p.id}`} rows={2} maxLength={5000} autoFocus className={inputClass} value={replyText} onChange={(e) => setReplyText(e.target.value)} />
                        <FormError error={reply.error} />
                        <div className="flex gap-2">
                          <SubmitButton size="sm" pending={reply.isPending} pendingLabel="Replying..." disabled={!replyText.trim()}>Reply</SubmitButton>
                          <button type="button" className="text-xs text-muted-foreground hover:underline" onClick={() => { setReplyTo(null); setReplyText("") }}>Cancel</button>
                        </div>
                      </form>
                    ) : (
                      <button type="button" onClick={() => { setReplyTo(p.id); setReplyText("") }} className="mt-2 text-xs font-medium text-primary hover:underline">Reply<span className="sr-only"> to {p.user?.name || "member"}</span></button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : null}
      </QueryState>
      <ConfirmDialog open={toDelete !== null} onOpenChange={(o) => !o && setToDelete(null)} title="Delete this post?" description="Replies to it are deleted too." pending={delPost.isPending} error={delPost.error} onConfirm={() => toDelete && delPost.mutate(toDelete)} />
      <ConfirmDialog open={confirmForum} onOpenChange={setConfirmForum} title="Delete this forum?" description="All posts in it will be removed." pending={delForum.isPending} error={delForum.error} onConfirm={() => delForum.mutate()} />
    </div>
  )
}

function PostBody({ p, canDelete, onDelete }: { p: ForumPost; canDelete: boolean; onDelete: () => void }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
        <span>{p.user?.name || "Member"} - {formatDate(p.createdAt)}</span>
        {canDelete ? <button type="button" aria-label="Delete post" onClick={onDelete} className="rounded p-1 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Trash2 className="h-4 w-4" aria-hidden /></button> : null}
      </div>
      <p className="whitespace-pre-wrap text-sm">{p.content}</p>
    </div>
  )
}
