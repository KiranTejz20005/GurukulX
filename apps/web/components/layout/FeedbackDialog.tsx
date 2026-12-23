"use client"

import * as React from "react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { CopyButton, Field, inputClass } from "@/components/page/kit"
import { SUPPORT_EMAIL } from "@/components/layout/support"

/** Mail programs and browsers cut off very long mailto links. */
const MAX_LENGTH = 1500

interface FeedbackDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

/** There is no feedback endpoint: this only prepares an email, and says so. */
export function FeedbackDialog({ open, onOpenChange }: FeedbackDialogProps) {
  const [feedback, setFeedback] = React.useState("")
  const [opened, setOpened] = React.useState(false)
  const text = feedback.trim()

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!text) return
    window.location.href = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("GurukulX feedback")}&body=${encodeURIComponent(text)}`
    setOpened(true)
  }
  const handleOpenChange = (next: boolean) => {
    if (!next) setOpened(false)
    onOpenChange(next)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[420px]">
        <DialogHeader className="text-left">
          <DialogTitle>Send feedback</DialogTitle>
          <DialogDescription>
            This opens a message in your email app. Nothing is sent until you send it there.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <Field label="Your feedback" htmlFor="feedback-text">
            <textarea
              id="feedback-text"
              required
              rows={5}
              maxLength={MAX_LENGTH}
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              className={inputClass}
            />
          </Field>
          {opened ? (
            <div role="status" className="space-y-2 rounded-lg border border-border p-3 text-sm">
              <p>If your email app did not open, copy your message and send it to <span className="break-all font-medium">{SUPPORT_EMAIL}</span>.</p>
              <CopyButton text={text} label="Copy message" />
            </div>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => handleOpenChange(false)}>Close</Button>
            <Button type="submit" disabled={!text}>Open email app</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
