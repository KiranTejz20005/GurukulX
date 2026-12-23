"use client"

import * as React from "react"
import { Loader2, Check, Circle } from "lucide-react"
import { PASSWORD_RULES } from "@/lib/password"

export const inputClass =
  "w-full bg-background border border-border rounded-lg p-2.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/60 focus:border-primary transition-colors aria-[invalid=true]:border-destructive"

interface FieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string
  error?: string | null
  hint?: React.ReactNode
  labelAside?: React.ReactNode
}

export const Field = React.forwardRef<HTMLInputElement, FieldProps>(function Field(
  { label, error, hint, labelAside, id, ...rest },
  ref,
) {
  const autoId = React.useId()
  const fieldId = id ?? autoId
  const errId = `${fieldId}-error`
  const hintId = `${fieldId}-hint`
  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <label htmlFor={fieldId} className="block text-sm font-medium text-foreground">
          {label}
        </label>
        {labelAside}
      </div>
      <input
        ref={ref}
        id={fieldId}
        aria-invalid={error ? true : undefined}
        aria-describedby={[error ? errId : null, hint ? hintId : null].filter(Boolean).join(" ") || undefined}
        className={inputClass}
        {...rest}
      />
      {hint ? (
        <div id={hintId} className="mt-1 text-xs text-muted-foreground">
          {hint}
        </div>
      ) : null}
      {error ? (
        <p id={errId} className="mt-1 text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
})

export function PasswordRules({ value }: { value: string }) {
  return (
    <ul className="space-y-0.5" aria-label="Password requirements">
      {PASSWORD_RULES.map((r) => {
        const ok = r.test(value)
        return (
          <li key={r.id} className={`flex items-center gap-1.5 ${ok ? "text-foreground" : ""}`}>
            {ok ? <Check className="w-3 h-3 text-success" aria-hidden /> : <Circle className="w-3 h-3" aria-hidden />}
            <span>{r.label}</span>
            <span className="sr-only">{ok ? " (met)" : " (not met)"}</span>
          </li>
        )
      })}
    </ul>
  )
}

/** aria-live error banner; always rendered so screen readers announce changes. */
export function FormAlert({ message, tone = "error" }: { message?: string | null; tone?: "error" | "info" }) {
  return (
    <div role={tone === "error" ? "alert" : "status"} aria-live="polite">
      {message ? (
        <p
          className={
            tone === "error"
              ? "text-sm rounded-lg border border-destructive/40 bg-destructive/10 text-destructive px-3 py-2"
              : "text-sm rounded-lg border border-primary/30 bg-primary/10 text-foreground px-3 py-2"
          }
        >
          {message}
        </p>
      ) : null}
    </div>
  )
}

export function SubmitButton({ loading, children }: { loading: boolean; children: React.ReactNode }) {
  return (
    <button
      type="submit"
      disabled={loading}
      aria-busy={loading}
      className="w-full bg-primary text-primary-foreground font-semibold rounded-lg p-2.5 mt-4 hover:bg-primary/90 transition-colors flex justify-center items-center h-10 disabled:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background"
    >
      {loading ? (
        <>
          <Loader2 className="w-5 h-5 animate-spin" aria-hidden />
          <span className="sr-only">Please wait</span>
        </>
      ) : (
        children
      )}
    </button>
  )
}
