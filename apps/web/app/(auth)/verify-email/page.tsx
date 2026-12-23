import { Suspense } from "react"
import { VerifyEmail } from "./VerifyEmail"

export const metadata = { title: "Confirm your email - GurukulX" }

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={null}>
      <VerifyEmail />
    </Suspense>
  )
}
