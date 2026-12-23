import { Ban, CircleCheck, Clock } from "lucide-react"
import { getWebOrigin } from "@/lib/config"

export type CertificateState = "valid" | "expired" | "revoked" | "invalid"

/** The API leaves `status` at ACTIVE after the expiry date of a certificate has passed. */
export function certificateState(c: { status: string; expiresAt: string | null }, now = Date.now()): CertificateState {
  if (c.status === "REVOKED") return "revoked"
  if (c.status === "EXPIRED") return "expired"
  if (c.status !== "ACTIVE") return "invalid"
  return c.expiresAt && new Date(c.expiresAt).getTime() < now ? "expired" : "valid"
}

/** One sentence for a certificate that no longer counts. A renewed certificate is retired before its expiry date. */
export function certificateNotice(state: CertificateState, expiresAt: string | null, now = Date.now()): string | null {
  if (state === "valid") return null
  if (state === "revoked") return "This certificate was revoked and is no longer valid."
  if (state === "invalid") return "This certificate is not valid."
  return expiresAt && new Date(expiresAt).getTime() < now
    ? `This certificate expired on ${longDate(expiresAt)}.`
    : "This certificate is no longer current. It was replaced by a newer one."
}

const LABEL: Record<CertificateState, string> = { valid: "Valid", expired: "Expired", revoked: "Revoked", invalid: "Not valid" }

export function CertificateIcon({ state, className }: { state: CertificateState; className?: string }) {
  const Icon = state === "valid" ? CircleCheck : state === "expired" ? Clock : Ban
  const color = state === "valid" ? "text-success" : state === "expired" ? "text-warning" : "text-destructive"
  return <Icon className={`${color} shrink-0 ${className ?? "h-4 w-4"}`} aria-hidden />
}

export function CertificateBadge({ state }: { state: CertificateState }) {
  return <span className="inline-flex items-center gap-1.5 text-sm"><CertificateIcon state={state} /> {LABEL[state]}</span>
}

export const certificateHref = (number: string) => `/certificates/${encodeURIComponent(number)}`
export const verifyHref = (number: string) => `/verify/${encodeURIComponent(number)}`
export const verifyUrl = (number: string) => `${getWebOrigin()}${verifyHref(number)}`

export function longDate(d: string): string {
  const date = new Date(d)
  return Number.isNaN(date.getTime()) ? "-" : date.toLocaleDateString(undefined, { dateStyle: "long" })
}

/** Route parameters arrive percent-encoded; a malformed one is used as it is. */
export function decodeParam(raw: string): string {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}
