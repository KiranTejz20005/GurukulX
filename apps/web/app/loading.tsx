export default function Loading() {
  return (
    <div role="status" aria-live="polite" className="min-h-[50vh] flex items-center justify-center text-sm text-muted-foreground">
      <span className="animate-pulse">Loading...</span>
    </div>
  )
}
