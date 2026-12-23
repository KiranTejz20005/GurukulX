"use client"

import * as React from "react"
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query"
import { api, type NotificationItem, type NotificationPage } from "@/lib/api"
import { useAuth } from "@/providers/AuthProvider"

export type NotificationFilter = "all" | "unread"
type Cache = InfiniteData<NotificationPage, number>
type Action =
  | { kind: "read"; id: string }
  | { kind: "delete"; id: string }
  | { kind: "read-all" }
  | { kind: "clear" }

const PAGE_SIZE = 20

const send = (a: Action): Promise<unknown> => {
  switch (a.kind) {
    case "read":
      return api.notifications.markOneRead(a.id)
    case "delete":
      return api.notifications.deleteOne(a.id)
    case "read-all":
      return api.notifications.markAllRead()
    case "clear":
      return api.notifications.clearAll()
  }
}

/** The list as it will look once the API has accepted the action. */
function applyAction(cache: Cache, action: Action, filter: NotificationFilter): Cache {
  let unreadDelta = 0
  let removed = 0
  const change = (n: NotificationItem): NotificationItem[] => {
    if ("id" in action && n.id !== action.id) return [n]
    if (!n.read) unreadDelta -= 1
    const gone = action.kind === "delete" || action.kind === "clear" || filter === "unread"
    if (gone) {
      removed += 1
      return []
    }
    return [{ ...n, read: true }]
  }
  const pages = cache.pages.map((p) => ({ ...p, items: p.items.flatMap(change) }))
  const everything = !("id" in action)
  return {
    ...cache,
    pages: pages.map((p) => ({
      ...p,
      total: everything && (action.kind === "clear" || filter === "unread") ? 0 : Math.max(0, (p.total ?? 0) - removed),
      unreadCount: everything ? 0 : Math.max(0, p.unreadCount + unreadDelta),
    })),
  }
}

/**
 * The signed-in person's notifications, newest first. Polls while the tab is visible and again as soon as
 * it becomes visible.
 */
export function useNotifications(filter: NotificationFilter = "all", pollIntervalMs = 15_000) {
  const qc = useQueryClient()
  const { status, workspaceId } = useAuth()
  const root = React.useMemo(() => ["notifications", workspaceId], [workspaceId])

  const query = useInfiniteQuery({
    queryKey: [...root, filter],
    queryFn: ({ pageParam }) => api.notifications.getAll(pageParam, PAGE_SIZE, filter === "unread"),
    initialPageParam: 1,
    getNextPageParam: (last, pages) =>
      pages.length * PAGE_SIZE < (last.total ?? 0) ? pages.length + 1 : undefined,
    enabled: status === "authenticated",
    staleTime: 0,
    refetchInterval: pollIntervalMs,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: "always",
    // Switching the filter keeps the rows on screen; switching the workspace must not.
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[1] === workspaceId ? prev : undefined),
  })

  const action = useMutation({
    mutationKey: root,
    mutationFn: send,
    onMutate: async (a: Action) => {
      await qc.cancelQueries({ queryKey: root })
      const before = (["all", "unread"] as const).map(
        (f) => [f, qc.getQueryData<Cache>([...root, f])] as const,
      )
      for (const [f, data] of before) if (data) qc.setQueryData<Cache>([...root, f], applyAction(data, a, f))
      return { before }
    },
    onError: (_err, _a, ctx) => {
      for (const [f, data] of ctx?.before ?? []) if (data) qc.setQueryData<Cache>([...root, f], data)
    },
    onSettled: () => {
      // While another action is still on its way, a reload would bring back what it is about to change.
      if (qc.isMutating({ mutationKey: root }) === 1) void qc.invalidateQueries({ queryKey: root })
    },
  })

  /** Forget the extra pages so that polling a closed list costs one request. */
  const trim = React.useCallback(() => {
    for (const f of ["all", "unread"]) {
      qc.setQueryData<Cache>([...root, f], (d) =>
        d && d.pages.length > 1 ? { pages: d.pages.slice(0, 1), pageParams: d.pageParams.slice(0, 1) } : d,
      )
    }
  }, [qc, root])

  const { mutate } = action
  const pages = query.data?.pages
  const notifications = React.useMemo(() => {
    // Pages shift when something new arrives between two requests, so the same row can appear twice.
    const byId = new Map((pages ?? []).flatMap((p) => p.items).map((n) => [n.id, n]))
    const list = [...byId.values()]
    return filter === "unread" ? list.filter((n) => !n.read) : list
  }, [pages, filter])

  return {
    notifications,
    unreadCount: pages?.[0]?.unreadCount ?? 0,
    loading: query.isLoading || (query.isPlaceholderData && notifications.length === 0),
    refreshing: query.isRefetching,
    error: query.error,
    actionError: action.error,
    refresh: query.refetch,
    hasMore: query.hasNextPage && !query.isPlaceholderData,
    loadMore: () => void query.fetchNextPage(),
    loadingMore: query.isFetchingNextPage,
    loadMoreFailed: query.isFetchNextPageError,
    trim,
    markOneRead: React.useCallback((id: string) => mutate({ kind: "read", id }), [mutate]),
    markAllRead: React.useCallback(() => mutate({ kind: "read-all" }), [mutate]),
    deleteOne: React.useCallback((id: string) => mutate({ kind: "delete", id }), [mutate]),
    clearAll: React.useCallback(() => mutate({ kind: "clear" }), [mutate]),
  }
}
