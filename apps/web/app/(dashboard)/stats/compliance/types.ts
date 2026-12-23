import { AlertTriangle, CheckCircle2, CircleDashed, Clock, HelpCircle, PlayCircle, ShieldOff, UserCheck } from "lucide-react"
import { expectArray } from "../shared"

/** Statuses of one learner in one course, in the order they are shown. */
export const STATUSES = [
  { id: "compliant", label: "Compliant", icon: CheckCircle2, color: "text-success" },
  { id: "expiring_soon", label: "Expiring soon", icon: AlertTriangle, color: "text-warning" },
  { id: "in_grace_period", label: "In grace period", icon: Clock, color: "text-warning" },
  { id: "non_compliant", label: "Non-compliant", icon: ShieldOff, color: "text-destructive" },
  { id: "in_progress", label: "In progress", icon: PlayCircle, color: "text-muted-foreground" },
  { id: "not_started", label: "Not started", icon: CircleDashed, color: "text-muted-foreground" },
  { id: "waived", label: "Waived", icon: UserCheck, color: "text-muted-foreground" },
] as const
export const NO_RECORD = { id: "no_record", label: "No compliance course", icon: HelpCircle, color: "text-muted-foreground" } as const
export type StatusId = (typeof STATUSES)[number]["id"]

export type Overview = Record<StatusId | "no_record", number>

/** `GET /compliance/overview` */
export function parseOverview(value: unknown): Overview {
  const v = value as Partial<Overview> | null
  const ids = [...STATUSES.map((s) => s.id), NO_RECORD.id]
  if (!v || ids.some((id) => typeof v[id] !== "number")) throw new Error("Unexpected response for the compliance overview")
  return v as Overview
}

/** Row of `GET /compliance/courses` */
export interface ComplianceCourse {
  id: string
  title: string
  description: string | null
  /** 0 means that a completion never expires */
  validityMonths: number
  gracePeriodDays: number
  published: boolean
  totalLearners: number
  compliantCount: number
  expiringSoonCount: number
  gracePeriodCount: number
  nonCompliantCount: number
  inProgressCount: number
  notStartedCount: number
  waivedCount: number
  complianceRate: number
}

/** Row of `learners` in `GET /stats/compliance` */
export interface ComplianceLearner {
  id: string
  userId: string
  name: string
  email: string
  courseId: string
  courseTitle: string
  progressPercentage: number
  status: StatusId
  certifiedAt: string | null
  validUntil: string | null
}

/** This endpoint returns every learner at once and writes statuses in upper case. */
export function parseLearners(value: unknown): ComplianceLearner[] {
  const rows = expectArray<Omit<ComplianceLearner, "status"> & { status: string }>((value as { learners?: unknown } | null)?.learners, "compliance learners")
  return rows.map((r) => ({ ...r, status: r.status.toLowerCase() as StatusId }))
}
