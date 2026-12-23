import { describe, it, expect } from "vitest"
import { formatMarkdown, type Format } from "./markdown-format"

/** `[` and `]` mark the selection in the input and in the expected output. */
function run(kind: Format, marked: string) {
  const s = marked.indexOf("[")
  const e = marked.indexOf("]") - 1
  const value = marked.replace("[", "").replace("]", "")
  const r = formatMarkdown(kind, value, s, e)
  const out = value.slice(0, r.from) + r.text + value.slice(r.to)
  return `${out.slice(0, r.start)}[${out.slice(r.start, r.end)}]${out.slice(r.end)}`
}

describe("formatMarkdown", () => {
  it.each<[Format, string, string]>([
    ["bold", "say [hello] now", "say **[hello]** now"],
    ["bold", "say [hello ]now", "say **[hello]** now"],
    ["bold", "say **[hello]** now", "say [hello] now"],
    ["bold", "say [**hello**] now", "say [hello] now"],
    ["bold", "[]", "**[bold text]**"],
    ["bold", "[- one\n\ntwo]", "[- **one**\n\n**two**]"],
    ["italic", "a [word]", "a *[word]*"],
    ["italic", "a [**word**]", "a _[**word**]_"],
    ["italic", "a **[word]**", "a ***[word]***"],
    ["heading", "one\ntw[]o", "one\n## tw[]o"],
    ["heading", "## tw[]o", "tw[]o"],
    ["heading", "#### tw[]o\n", "tw[]o\n"],
    ["list", "[one\ntwo\n]three", "[- one\n- two]\nthree"],
    ["list", "[- one\n- two]", "[one\ntwo]"],
    ["list", "[]", "- []"],
    ["code", "run [npm]", "run `[npm]`"],
    ["code", "x [a\nb] y", "x \n```\n[a\nb]\n```\n y"],
  ])("%s: %j", (kind, input, expected) => expect(run(kind, input)).toBe(expected))

  it("builds links around text or an address and selects what is missing", () => {
    expect(formatMarkdown("link", "see docs", 4, 8)).toEqual({ from: 4, to: 8, text: "[docs](https://)", start: 11, end: 19 })
    const url = "https://a.co"
    const r = formatMarkdown("link", url, 0, url.length)
    expect(r.text).toBe("[link text](https://a.co)")
    expect(r.text.slice(r.start, r.end)).toBe("link text")
  })
})
