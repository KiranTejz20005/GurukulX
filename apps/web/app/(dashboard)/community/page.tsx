"use client"

import Link from "next/link"
import { MessageSquare, Plus } from "lucide-react"
import { useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { EmptyState, PageHeader, QueryState, useRole } from "@/components/page/kit"
import { plural } from "@/components/people/batches"
import { linkClass } from "@/components/people/ui"

export default function CommunityPage() {
  const { isStaff } = useRole()
  const query = useQuery({ queryKey: ["forums"], queryFn: api.forums.getAll })
  const forums = query.data?.items ?? []
  return (
    <div>
      <PageHeader title="Community" description="Discussion forums for your learners." actions={isStaff ? <Link href="/community/new" className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"><Plus className="h-4 w-4" aria-hidden /> New forum</Link> : null} />
      <QueryState query={query} isEmpty={forums.length === 0} empty={<EmptyState icon={<MessageSquare className="h-8 w-8" />} title="No forums yet" description={isStaff ? "Create a forum to start a conversation." : "No forums have been created yet."} action={isStaff ? <Link href="/community/new" className={`text-sm ${linkClass}`}>Create a forum</Link> : undefined} />}>
        <ul className="grid gap-4 sm:grid-cols-2">
          {forums.map((f) => (
            <li key={f.id}>
              <Link href={`/community/${f.id}`} className="block rounded-xl border border-border bg-card p-5 hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <h2 className="break-words font-semibold">{f.title}</h2>
                <p className="mt-1 line-clamp-2 break-words text-sm text-muted-foreground">{f.description || "No description."}</p>
                <p className="mt-3 text-xs text-muted-foreground">{plural(f._count?.posts ?? f.posts?.length ?? 0, "post")}</p>
              </Link>
            </li>
          ))}
        </ul>
      </QueryState>
    </div>
  )
}
