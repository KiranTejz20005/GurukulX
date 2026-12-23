"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { FormError } from "@/components/page/kit"
import { certificateHref } from "./certificate"

/**
 * For a course whose lessons are all done but which was never completed, which happens when its author removed
 * the last open lesson. Completes it and opens the certificate.
 */
export function FinishCourse({ courseId, title }: { courseId: string; title: string }) {
  const router = useRouter()
  const qc = useQueryClient()
  const claim = useMutation({
    mutationFn: () => api.learner.claimCertificate(courseId),
    onSuccess: (c) => {
      void qc.invalidateQueries({ queryKey: ["learn"] })
      router.push(certificateHref(c.certificateNumber))
    },
  })
  const busy = claim.isPending || claim.isSuccess
  return (
    <div className="space-y-2">
      <p className="text-sm">All lessons are done. Finish the course to get your certificate.</p>
      <Button onClick={() => claim.mutate()} disabled={busy} aria-busy={busy}>{busy ? "Finishing..." : "Finish course"}<span className="sr-only">: {title}</span></Button>
      <FormError error={claim.error} />
    </div>
  )
}
