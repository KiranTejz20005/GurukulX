"use client"

import { usePathname, useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"

/** Lets staff see programs the way learners do. The choice lives in the URL (`?view=learner`). */
export function ViewSwitch({ learnerView }: { learnerView: boolean }) {
  const router = useRouter()
  const pathname = usePathname()
  return (
    <div role="group" aria-label="View" className="mb-6 flex flex-wrap gap-2">
      <Button variant={learnerView ? "outline" : "secondary"} aria-pressed={!learnerView} onClick={() => router.replace(pathname)}>Manage</Button>
      <Button variant={learnerView ? "secondary" : "outline"} aria-pressed={learnerView} onClick={() => router.replace(`${pathname}?view=learner`)}>Learner view</Button>
    </div>
  )
}
