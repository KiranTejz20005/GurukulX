/** The API takes at most this many people per request. */
export const BATCH_SIZE = 200
/** Upper limit for one go in the browser: ten requests. */
export const MAX_PEOPLE = 2000
export const MAX_FILE_BYTES = 1024 * 1024

export interface EmailList {
  /** trimmed, lower case, without duplicates */
  valid: string[]
  /** entries that are not an email address, as written */
  invalid: string[]
  /** how many valid entries were repeats */
  duplicates: number
}

const LOCAL = /^[a-z\d!#$%&'*+\-/=?^_`{|}~\u00A1-\uD7FF\uF900-\uFDCF\uFDF0-\uFFEF]+$/i
const LABEL = /^(?!-)[a-z\d\u00A1-\uFF00\uFF5F-\uFFFF-]{1,63}(?<!-)$/i
const TLD = /^(?:[a-z\u00A1-\u00A8\u00AA-\uD7FF\uF900-\uFDCF\uFDF0-\uFFEF]{2,}|xn[a-z\d-]{2,})$/i

/** Same rules as the API's validator: one address it rejects would fail the whole request. */
export function isEmail(value: string): boolean {
  const at = value.lastIndexOf("@")
  if (at < 1 || value.length > 254) return false
  const local = value.slice(0, at)
  const labels = value.slice(at + 1).split(".")
  return (
    new TextEncoder().encode(local).length <= 64 &&
    local.split(".").every((p) => LOCAL.test(p)) &&
    labels.length > 1 &&
    labels.every((l) => LABEL.test(l)) &&
    TLD.test(labels[labels.length - 1]!)
  )
}

const INVISIBLE = /\u00AD|\u200B|\u200C|\u200D|\u2060|\uFEFF/g
const letters = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "")
const isEmailHeading = (s: string) => ["email", "emails", "emailaddress", "emailaddresses", "emailid", "mail"].includes(letters(s))

const clean = (entry: string) => entry.replace(/^["'(<[\s]*(?:mailto:)?/i, "").replace(/["')>\]\s]+$/, "")

/** One piece of text between separators: an address, several addresses, or `Name <address>`. */
function splitSegment(segment: string): string[] {
  const text = segment.trim()
  if (!text) return []
  const bracketed = [...text.matchAll(/<([^<>]*)>/g)].map((m) => m[1]!)
  if (bracketed.length) {
    const outside = text.replace(/<[^<>]*>/g, " ").split(/\s+/).filter((w) => w.includes("@"))
    return [...bracketed, ...outside].map(clean).filter(Boolean)
  }
  const words = text.split(/\s+/)
  // "john doe@x.co" is a typo, not the address doe@x.co: keep it whole so it is reported.
  return (words.every((w) => w.includes("@")) ? words : [text]).map(clean).filter(Boolean)
}

const splitLine = (line: string) => line.replace(/"[^"]*"\s*(?=<)/g, "").split(/[,;]/).flatMap(splitSegment)

/** Splits pasted text into entries. Rows copied from a spreadsheet (tab separated) contribute their address cells. */
function splitText(text: string): string[] {
  return text.replace(INVISIBLE, "").split(/\r\n|\r|\n/).flatMap((line) => {
    const cells = line.split("\t").map((c) => c.trim()).filter(Boolean)
    if (cells.some(isEmailHeading)) return []
    if (cells.length < 2) return splitLine(line)
    const addresses = cells.filter((c) => c.includes("@"))
    return addresses.length ? addresses.flatMap(splitLine) : [cells.join(" ")]
  })
}

/** Reads addresses from pasted text: any mix of new lines, commas, semicolons, spaces and `Name <address>`. */
export function parseEmails(text: string): EmailList {
  const valid = new Set<string>()
  const invalid = new Set<string>()
  let duplicates = 0
  for (const entry of splitText(text)) {
    const email = entry.toLowerCase()
    if (!isEmail(email)) invalid.add(entry)
    else if (valid.has(email)) duplicates++
    else valid.add(email)
  }
  return { valid: [...valid], invalid: [...invalid], duplicates }
}

/** RFC 4180 reader: quoted fields may hold separators, line breaks and doubled quotes; CRLF, LF or CR end a row. */
export function parseCsv(text: string, delimiter: string): string[][] {
  return readCsv(text, delimiter, true) ?? readCsv(text, delimiter, false) ?? []
}

/** null when a quoted field never ends; the caller then reads quotes as ordinary text instead of losing the rest. */
function readCsv(text: string, delimiter: string, quotes: boolean): string[][] | null {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ""
  let quoted = false
  const endRow = () => {
    row.push(cell)
    if (row.some((c) => c.trim())) rows.push(row)
    row = []
    cell = ""
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (quoted) {
      if (ch !== '"') cell += ch
      else if (text[i + 1] === '"') {
        cell += '"'
        i++
      } else quoted = false
    } else if (quotes && ch === '"' && !cell.trim()) {
      quoted = true
      cell = ""
    } else if (ch === delimiter) {
      row.push(cell)
      cell = ""
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++
      endRow()
    } else cell += ch
  }
  if (quoted) return null
  endRow()
  return rows
}

/** Cells holding nothing but addresses, with or without a display name. */
const countEmails = (cells: string[]) =>
  cells.filter((c) => {
    const found = c.includes("@") ? splitLine(c) : []
    return found.length > 0 && found.every(isEmail)
  }).length

/** Reads the separator from the file itself: the one that isolates the most addresses. */
function readTable(text: string): string[][] {
  const hint = /^sep=(.)(?:\r\n|\r|\n|$)/i.exec(text)
  if (hint) return parseCsv(text.slice(hint[0].length), hint[1]!)
  let best: string[][] = []
  let bestCount = -1
  for (const delimiter of [",", ";", "\t", "|"]) {
    const rows = parseCsv(text, delimiter)
    const count = countEmails(rows.flat())
    if (count > bestCount) {
      best = rows
      bestCount = count
    }
  }
  return best
}

export interface EmailFile {
  /** everything found in the email column, valid or not */
  entries: string[]
  /** rows without an address */
  missing: number
}

/**
 * Addresses of a CSV file. With a heading row only the email column is read; without one, every cell that looks
 * like an address is.
 */
export function parseEmailFile(text: string): EmailFile {
  const rows = readTable(text.replace(INVISIBLE, ""))
  const firstAddress = rows.findIndex((r) => r.some((c) => c.includes("@")))
  const top = firstAddress < 0 ? rows : rows.slice(0, firstAddress)
  const headingAt = top.findIndex((r) => r.some((c) => letters(c).includes("email") || isEmailHeading(c)))
  const body = headingAt < 0 ? rows : rows.slice(headingAt + 1)
  const column = headingAt < 0 ? -1 : emailColumn(rows[headingAt]!, body)

  const entries: string[] = []
  let missing = 0
  for (const row of body) {
    const cells = column < 0 ? row.filter((c) => c.includes("@")) : [row[column] ?? ""]
    const found = cells.flatMap((c) => c.split(/\r\n|\r|\n/)).flatMap(splitLine)
    if (found.length) entries.push(...found)
    else missing++
  }
  return { entries, missing }
}

/** The best filled of the columns headed exactly "email", else of those that mention it ("Work email"); -1 if none has any. */
function emailColumn(heading: string[], body: string[][]): number {
  for (const matches of [isEmailHeading, (h: string) => letters(h).includes("email")]) {
    let best = -1
    let bestCount = 0
    heading.forEach((h, i) => {
      const count = matches(h) ? countEmails(body.map((r) => r[i] ?? "")) : 0
      if (count > bestCount) {
        best = i
        bestCount = count
      }
    })
    if (best >= 0) return best
  }
  return -1
}

/** Excel saves "Unicode text" as UTF-16; everything else is read as UTF-8. */
export function decodeText(bytes: Uint8Array): string {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8"
  return new TextDecoder(encoding).decode(bytes)
}

/** Reads a chosen file, or throws an Error whose message can be shown as it is. */
export async function readEmailFile(file: File): Promise<EmailFile> {
  if (file.size > MAX_FILE_BYTES) throw new Error("This file is larger than 1 MB. Split it into smaller files.")
  const bytes = new Uint8Array(await file.arrayBuffer())
  // Excel workbooks are zip archives ("PK"); older ones start with D0 CF.
  if ((bytes[0] === 0x50 && bytes[1] === 0x4b) || (bytes[0] === 0xd0 && bytes[1] === 0xcf)) throw new Error("This is an Excel workbook. Save it as CSV and upload that file.")
  const result = parseEmailFile(decodeText(bytes))
  if (!result.entries.length) throw new Error("No email addresses were found in this file.")
  return result
}
