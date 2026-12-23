"use client"

import * as React from "react"
import Link from "next/link"
import { Award, Bell, ClipboardCheck, UserRound, Webhook } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog"
import { useAuth } from "@/providers/AuthProvider"
import { filterByRole } from "@/lib/nav"
import type { Role } from "@/lib/auth-types"

interface WhatsNewDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

const UPDATES: { title: string; desc: string; icon: typeof Bell; href?: string; minRole?: Role }[] = [
  { title: "Your account", desc: "Change your name and password, choose which emails you get, and sign out other devices.", icon: UserRound, href: "/account" },
  { title: "Certificates", desc: "Your certificates have their own page.", icon: Award, href: "/certificates" },
  { title: "Notifications for everyone", desc: "Learners are now told about grades, certificates, new enrollments and replies. Open the bell at the top of the page.", icon: Bell },
  { title: "Grading", desc: "Submitted assignments from all courses in one list.", icon: ClipboardCheck, href: "/grading", minRole: "INSTRUCTOR" },
  { title: "Webhooks", desc: "Send workspace events to your own systems.", icon: Webhook, href: "/webhooks", minRole: "ADMIN" },
]

export function WhatsNewDialog({ open, onOpenChange }: WhatsNewDialogProps) {
  const { role } = useAuth()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[480px]">
        <DialogHeader className="text-left">
          <DialogTitle>What&apos;s new</DialogTitle>
          <DialogDescription>Recent additions you can use.</DialogDescription>
        </DialogHeader>
        <ul className="divide-y divide-border">
          {filterByRole(UPDATES, role).map((u) => (
            <li key={u.title} className="flex items-start gap-3 py-3">
              <u.icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              <div className="min-w-0 text-sm">
                {u.href ? (
                  <Link href={u.href} onClick={() => onOpenChange(false)} className="font-medium underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    {u.title}
                  </Link>
                ) : (
                  <p className="font-medium">{u.title}</p>
                )}
                <p className="mt-0.5 text-muted-foreground">{u.desc}</p>
              </div>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  )
}
