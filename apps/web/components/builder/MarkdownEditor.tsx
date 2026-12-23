"use client"

import * as React from "react"
import { Bold, Code, Heading, Italic, Link as LinkIcon, List } from "lucide-react"
import { Markdown } from "@/components/page/markdown"
import { inputClass } from "@/components/page/kit"
import { formatMarkdown, type Format } from "./markdown-format"

const TOOLS: Array<[Format, string, typeof Bold]> = [
  ["heading", "Heading", Heading],
  ["bold", "Bold", Bold],
  ["italic", "Italic", Italic],
  ["link", "Link", LinkIcon],
  ["list", "List", List],
  ["code", "Code", Code],
]

const count = (n: number) => n.toLocaleString("en-US")

/** Textarea for Markdown with a formatting toolbar and a preview that looks like the lesson page. */
export function MarkdownEditor({ id, label, value, onChange, maxLength, disabled, placeholder }: {
  id: string
  label: string
  value: string
  onChange: (v: string) => void
  maxLength: number
  disabled?: boolean
  placeholder?: string
}) {
  const [preview, setPreview] = React.useState(false)
  const area = React.useRef<HTMLTextAreaElement>(null)
  const selection = React.useRef<[number, number] | null>(null)

  // The caret can only be placed once React has written the new text into the textarea.
  React.useLayoutEffect(() => {
    const el = area.current
    if (!selection.current || !el) return
    el.setSelectionRange(...selection.current)
    selection.current = null
  }, [value])

  const apply = (kind: Format) => {
    const el = area.current
    if (!el) return
    const edit = formatMarkdown(kind, value, el.selectionStart, el.selectionEnd)
    const next = value.slice(0, edit.from) + edit.text + value.slice(edit.to)
    if (next.length > maxLength) return
    selection.current = [edit.start, edit.end]
    el.focus()
    el.setSelectionRange(edit.from, edit.to)
    // Typing it in keeps the browser's undo history; browsers without the command get the text through state.
    const typed = typeof document.execCommand === "function" && document.execCommand("insertText", false, edit.text)
    if (!typed) onChange(next)
  }

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium">{label}</label>
        <div role="group" aria-label="Write or preview" className="flex rounded-lg border border-border p-0.5">
          {([["Write", false], ["Preview", true]] as const).map(([name, on]) => (
            <button
              key={name}
              type="button"
              aria-pressed={preview === on}
              onClick={() => setPreview(on)}
              className={`min-h-9 rounded-md px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${preview === on ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              {name}
            </button>
          ))}
        </div>
      </div>

      {/* Hidden rather than removed while previewing, so undo history and scroll position survive. */}
      <div hidden={preview} className="space-y-1.5">
        {disabled ? null : (
          <div role="group" aria-label="Text formatting" className="flex flex-wrap gap-1">
            {TOOLS.map(([kind, name, Icon]) => (
              <button
                key={kind}
                type="button"
                aria-label={name}
                title={name}
                onClick={() => apply(kind)}
                className="flex h-10 w-10 items-center justify-center rounded-md border border-border text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:h-8 lg:w-8"
              >
                <Icon className="h-4 w-4" aria-hidden />
              </button>
            ))}
          </div>
        )}
        <textarea
          id={id}
          ref={area}
          rows={14}
          className={`${inputClass} font-mono disabled:opacity-60`}
          value={value}
          disabled={disabled}
          maxLength={maxLength}
          aria-describedby={`${id}-hint`}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          ## heading, **bold**, *italic*, - list item, [link text](https://address), `code`. Line breaks are kept.
        </p>
      </div>
      {preview ? (
        <div role="region" aria-label="Preview" className="min-h-40 overflow-x-auto rounded-lg border border-border p-4">
          {value.trim() ? <Markdown>{value}</Markdown> : <p className="text-sm text-muted-foreground">Nothing to preview yet.</p>}
        </div>
      ) : null}
      {value.length > maxLength * 0.9 ? (
        <p className="text-xs text-muted-foreground">{count(value.length)} of {count(maxLength)} characters used.</p>
      ) : null}
    </div>
  )
}
