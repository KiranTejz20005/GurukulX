import * as React from "react"
import { cn } from "@/lib/utils"

/**
 * Markdown subset for lesson text: headings, bold, italic, strikethrough, inline and fenced code, links, images,
 * nested lists, quotes, rules. It builds React elements only, so HTML in the source is shown as text and never run.
 * A single line break stays a line break: lessons written before Markdown support keep their layout.
 */
export function Markdown({ children, className }: { children: string; className?: string }) {
  const blocks = React.useMemo(() => renderBlocks(children.replace(/\r\n?/g, "\n").split("\n")), [children])
  return <div className={cn("space-y-4 break-words text-base leading-7", className)}>{blocks}</div>
}

/** Only addresses that cannot run code. Relative links stay inside the app. */
export function safeHref(raw: string): string | null {
  const url = raw.trim()
  if (/^(https?:\/\/|mailto:)/i.test(url)) return url
  if (/^(#|\/(?![/\\]))/.test(url)) return url
  return null
}

const INLINE =
  /(`+)([\s\S]+?)\1(?!`)|!\[([^\]\n]*)\]\(([^\s)]+)\)|\[([^\]\n]+)\]\(([^\s)]+)\)|\*\*(?=\S)([\s\S]+?)\*\*|~~(?=\S)([\s\S]+?)~~|\*(?=[^\s*])([^*\n]+?)\*|(?<![\w_])_(?=[^\s_])([^_\n]+?)_(?!\w)|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])|\\([\\`*_[\]()#+\-.!~>|])|(\n)/

function inline(text: string, depth = 0): React.ReactNode[] {
  const out: React.ReactNode[] = []
  let rest = text
  while (rest) {
    const m = depth > 8 ? null : INLINE.exec(rest)
    if (!m) {
      out.push(rest)
      break
    }
    if (m.index) out.push(rest.slice(0, m.index))
    const key = out.length
    const [, , code, alt, src, label, href, bold, strike, star, under, auto, escaped, br] = m
    if (code !== undefined) out.push(<code key={key} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.9em]">{code}</code>)
    else if (src !== undefined) {
      const url = safeHref(src)
      // Lesson images come from any host, so next/image (which needs an allow-list) does not fit.
      // eslint-disable-next-line @next/next/no-img-element
      out.push(url && !url.startsWith("mailto:") ? <img key={key} src={url} alt={alt ?? ""} loading="lazy" className="max-h-[32rem] max-w-full rounded-xl" /> : m[0])
    } else if (href !== undefined) {
      const url = safeHref(href)
      out.push(url ? <Anchor key={key} href={url}>{inline(label ?? "", depth + 1)}</Anchor> : m[0])
    } else if (bold !== undefined) out.push(<strong key={key}>{inline(bold, depth + 1)}</strong>)
    else if (strike !== undefined) out.push(<del key={key}>{inline(strike, depth + 1)}</del>)
    else if (star !== undefined || under !== undefined) out.push(<em key={key}>{inline(star ?? under ?? "", depth + 1)}</em>)
    else if (auto !== undefined) out.push(<Anchor key={key} href={auto}>{auto}</Anchor>)
    else if (escaped !== undefined) out.push(escaped)
    else if (br !== undefined) out.push(<br key={key} />)
    rest = rest.slice(m.index + m[0].length)
  }
  return out
}

function Anchor({ href, children }: { href: string; children: React.ReactNode }) {
  const external = /^https?:/i.test(href)
  return (
    <a href={href} {...(external ? { target: "_blank", rel: "noopener noreferrer nofollow" } : {})} className="font-medium text-primary underline underline-offset-2 hover:no-underline">
      {children}
    </a>
  )
}

const FENCE = /^ {0,3}(```+|~~~+)\s*([\w+-]*)\s*$/
const HEADING = /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/
const RULE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/
const QUOTE = /^ {0,3}>\s?(.*)$/

// The page title is the only <h1>, so lesson headings start one level lower.
const HEADINGS = [
  ["h2", "pt-2 text-2xl font-bold tracking-tight"],
  ["h3", "pt-2 text-xl font-semibold tracking-tight"],
  ["h4", "pt-1 text-lg font-semibold"],
  ["h5", "font-semibold"],
  ["h6", "text-sm font-semibold"],
  ["h6", "text-sm font-semibold text-muted-foreground"],
] as const

const startsBlock = (l: string) => FENCE.test(l) || HEADING.test(l) || RULE.test(l) || ITEM.test(l) || QUOTE.test(l)

function renderBlocks(lines: string[], depth = 0): React.ReactNode[] {
  const out: React.ReactNode[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]!
    const key = out.length
    if (!line.trim()) {
      i++
      continue
    }
    const fence = FENCE.exec(line)
    if (fence) {
      const body: string[] = []
      const close = new RegExp(`^ {0,3}${fence[1]![0] === "`" ? "`" : "~"}{${fence[1]!.length},}\\s*$`)
      i++
      while (i < lines.length && !close.test(lines[i]!)) body.push(lines[i++]!)
      i++
      out.push(<pre key={key} tabIndex={0} className="overflow-x-auto rounded-xl border border-border bg-muted p-4 font-mono text-sm leading-6"><code>{body.join("\n")}</code></pre>)
      continue
    }
    const heading = HEADING.exec(line)
    if (heading) {
      const [Tag, cls] = HEADINGS[heading[1]!.length - 1]!
      out.push(<Tag key={key} className={cls}>{inline(heading[2]!)}</Tag>)
      i++
      continue
    }
    if (RULE.test(line)) {
      out.push(<hr key={key} className="border-border" />)
      i++
      continue
    }
    if (depth < 6 && QUOTE.test(line)) {
      const body: string[] = []
      while (i < lines.length && QUOTE.test(lines[i]!)) body.push(QUOTE.exec(lines[i++]!)![1]!)
      out.push(<blockquote key={key} className="space-y-4 border-l-4 border-primary/40 pl-4 text-muted-foreground">{renderBlocks(body, depth + 1)}</blockquote>)
      continue
    }
    if (depth < 6 && ITEM.test(line)) {
      const [list, next] = renderList(lines, i, key, depth)
      out.push(list)
      i = next
      continue
    }
    const para = [line]
    i++
    while (i < lines.length && lines[i]!.trim() && !startsBlock(lines[i]!)) para.push(lines[i++]!)
    out.push(<p key={key}>{inline(para.join("\n"))}</p>)
  }
  return out
}

function renderList(lines: string[], start: number, key: number, depth: number): [React.ReactNode, number] {
  const first = ITEM.exec(lines[start]!)!
  const indent = first[1]!.length
  const ordered = /\d/.test(first[2]!)
  const items: string[][] = []
  let i = start
  while (i < lines.length) {
    const m = ITEM.exec(lines[i]!)
    if (m && m[1]!.length <= indent + 1) {
      if (m[1]!.length < indent || /\d/.test(m[2]!) !== ordered) break
      items.push([m[3]!])
    } else if (lines[i]!.trim()) {
      // deeper lines belong to the current item; other text ends the list
      if (!m && !/^\s{2,}/.test(lines[i]!)) break
      items[items.length - 1]!.push(lines[i]!.replace(new RegExp(`^\\s{0,${indent + first[2]!.length + 1}}`), ""))
    } else {
      const next = lines[i + 1]
      if (!next || !(ITEM.test(next) || /^\s{2,}\S/.test(next))) break
      items[items.length - 1]!.push("")
    }
    i++
  }
  const List = ordered ? "ol" : "ul"
  return [
    <List key={key} {...(ordered ? { start: parseInt(first[2]!, 10) } : {})} className={cn("space-y-1 pl-6", ordered ? "list-decimal" : "list-disc")}>
      {items.map((body, n) => {
        const nested = body.length > 1 && body.slice(1).some((l) => l.trim())
        return <li key={n}>{nested ? <>{inline(body[0]!)}{renderBlocks(body.slice(1), depth + 1)}</> : inline(body[0]!)}</li>
      })}
    </List>,
    i,
  ]
}
