"use client"

import * as React from "react"
import { Upload } from "lucide-react"
import { Button } from "@/components/ui/button"
import { inputClass } from "@/components/page/kit"
import { MAX_PEOPLE, readEmailFile, type EmailList } from "./emails"
import { plural } from "./batches"

const SHOWN = 10

/** Text box for many addresses plus a CSV upload that adds to it, with a live count of what will be used. */
export function EmailListInput({ id, value, onChange, parsed, disabled }: { id: string; value: string; onChange: (v: string) => void; parsed: EmailList; disabled?: boolean }) {
  const fileRef = React.useRef<HTMLInputElement>(null)
  const latest = React.useRef(value)
  const [fileNote, setFileNote] = React.useState<{ text: string; error: boolean } | null>(null)
  React.useEffect(() => { latest.current = value }, [value])

  const onFile = async (input: HTMLInputElement) => {
    const file = input.files?.[0]
    input.value = "" // choosing the same file again must work
    if (!file) return
    try {
      const { entries, missing } = await readEmailFile(file)
      const before = latest.current.trimEnd()
      onChange(`${before}${before ? "\n" : ""}${entries.join("\n")}\n`)
      setFileNote({ error: false, text: `Added ${plural(entries.length, "entry", "entries")} from ${file.name}.${missing ? ` ${plural(missing, "row")} had no email address.` : ""}` })
    } catch (e) {
      setFileNote({ error: true, text: e instanceof Error ? e.message : "This file could not be read." })
    }
  }

  const { valid, invalid, duplicates } = parsed
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium">Email addresses</label>
        <Button type="button" variant="outline" onClick={() => fileRef.current?.click()} disabled={disabled}><Upload aria-hidden /> Upload CSV</Button>
        <input ref={fileRef} type="file" hidden aria-label="CSV file" accept=".csv,.tsv,.txt,text/csv,text/plain" onChange={(e) => void onFile(e.currentTarget)} />
      </div>
      <textarea id={id} rows={6} className={inputClass} value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} spellCheck={false} autoCapitalize="none" aria-describedby={`${id}-hint ${id}-summary`} placeholder={"ada@example.com\ngrace@example.com"} />
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">Separate addresses with new lines, commas or semicolons.</p>
      {fileNote ? <p role={fileNote.error ? "alert" : "status"} className={`break-words text-sm ${fileNote.error ? "font-medium text-destructive" : "text-foreground"}`}>{fileNote.text}</p> : null}
      <div id={`${id}-summary`} aria-live="polite" className="space-y-1 text-sm">
        {value.trim() ? <p>{plural(valid.length, "valid address", "valid addresses")}{duplicates ? `, ${plural(duplicates, "duplicate")} removed` : ""}.</p> : null}
        {valid.length > MAX_PEOPLE ? <p className="font-medium">At most {MAX_PEOPLE} people can be added at once. Remove {valid.length - MAX_PEOPLE} to continue.</p> : null}
        {invalid.length ? (
          <div className="rounded-lg border border-warning/50 bg-warning/10 px-3 py-2">
            <p>{invalid.length === 1 ? "1 entry is not a valid email address and is skipped:" : `${invalid.length} entries are not valid email addresses and are skipped:`}</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              {invalid.slice(0, SHOWN).map((x) => <li key={x} className="break-all">{x.length > 120 ? `${x.slice(0, 120)}...` : x}</li>)}
            </ul>
            {invalid.length > SHOWN ? <p className="mt-1">and {invalid.length - SHOWN} more.</p> : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}
