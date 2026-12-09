import { Suspense } from "react"
import { AcceptInviteForm } from "./AcceptInviteForm"

export const metadata = { title: "Accept invitation - GurukulX" }

export default function AcceptInvitePage() {
  return (
    <Suspense fallback={null}>
      <AcceptInviteForm />
    </Suspense>
  )
}
