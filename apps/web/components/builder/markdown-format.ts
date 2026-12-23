export type Format = "heading" | "bold" | "italic" | "link" | "list" | "code"

/** Replace `[from, to)` with `text`, then select `[start, end)`. */
export interface TextEdit {
  from: number
  to: number
  text: string
  start: number
  end: number
}

const LINE_PREFIX = /^(\s*(?:(?:[-*+]|\d+[.)]|#{1,6}|>)\s+)?)(.*\S)(\s*)$/

/** Emphasis has to start and end next to a character, and cannot span lines. Applying it again removes it. */
function wrap(value: string, from: number, to: number, mark: string, placeholder: string): TextEdit {
  let [s, e] = [from, to]
  while (s < e && /\s/.test(value[s]!)) s++
  while (e > s && /\s/.test(value[e - 1]!)) e--
  const sel = value.slice(s, e)
  const n = mark.length
  if (sel.includes("\n")) {
    const text = sel.split("\n").map((l) => l.replace(LINE_PREFIX, (_m, pre: string, body: string, end: string) => `${pre}${mark}${body}${mark}${end}`)).join("\n")
    return { from: s, to: e, text, start: s, end: s + text.length }
  }
  // `*` next to another `*` belongs to bold text, not to italics
  const longer = (t: string) => n === 1 && (t.startsWith(mark + mark) || t.endsWith(mark + mark))
  const around = value.slice(Math.max(0, s - 2), s)
  if (s >= n && value.slice(s - n, s) === mark && value.slice(e, e + n) === mark && !longer(around)) {
    return { from: s - n, to: e + n, text: sel, start: s - n, end: e - n }
  }
  if (sel.length > 2 * n && sel.startsWith(mark) && sel.endsWith(mark) && !longer(sel)) {
    const text = sel.slice(n, -n)
    return { from: s, to: e, text, start: s, end: s + text.length }
  }
  const inner = sel || placeholder
  return { from: s, to: e, text: mark + inner + mark, start: s + n, end: s + n + inner.length }
}

/** Adds `prefix` to every selected line, or removes it when all of them already have it. */
function prefixLines(value: string, s: number, e: number, prefix: string, existing: RegExp): TextEdit {
  const from = s === 0 ? 0 : value.lastIndexOf("\n", s - 1) + 1
  const last = e > s && value[e - 1] === "\n" ? e - 1 : e
  const next = value.indexOf("\n", last)
  const to = next < 0 ? value.length : next
  const lines = value.slice(from, to).split("\n")
  const filled = lines.filter((l) => l.trim())
  const remove = filled.length > 0 && filled.every((l) => existing.test(l))
  const text = lines
    .map((l) => (!l.trim() && lines.length > 1 ? l : remove ? l.replace(existing, "") : prefix + l.replace(existing, "")))
    .join("\n")
  const caret = Math.max(from, s + text.length - (to - from))
  return s === e ? { from, to, text, start: caret, end: caret } : { from, to, text, start: from, end: from + text.length }
}

export function formatMarkdown(kind: Format, value: string, s: number, e: number): TextEdit {
  const sel = value.slice(s, e)
  switch (kind) {
    case "bold":
      return wrap(value, s, e, "**", "bold text")
    case "italic":
      return wrap(value, s, e, sel.includes("*") ? "_" : "*", "italic text")
    case "heading":
      return prefixLines(value, s, e, "## ", /^#{1,6}\s+/)
    case "list":
      return prefixLines(value, s, e, "- ", /^[-*+]\s+/)
    case "code": {
      if (!sel.includes("\n")) return wrap(value, s, e, "`", "code")
      const before = `${s > 0 && value[s - 1] !== "\n" ? "\n" : ""}\`\`\`\n`
      const body = sel.replace(/\n+$/, "")
      const after = "\n```" + (sel.endsWith("\n") || (e < value.length && value[e] !== "\n") ? "\n" : "")
      return { from: s, to: e, text: before + body + after, start: s + before.length, end: s + before.length + body.length }
    }
    case "link": {
      const label = sel.replace(/\s+/g, " ").trim()
      const isUrl = /^https?:\/\/\S+$/i.test(label)
      const [text, url] = isUrl ? ["link text", label] : [label || "link text", "https://"]
      // select what still has to be typed
      const start = isUrl ? s + 1 : s + text.length + 3
      return { from: s, to: e, text: `[${text}](${url})`, start, end: start + (isUrl ? text.length : url.length) }
    }
  }
}
