import { describe, expect, it } from "vitest"
import { render, screen } from "@testing-library/react"
import { Markdown, safeHref } from "./markdown"

const html = (src: string) => render(<Markdown>{src}</Markdown>).container

describe("Markdown", () => {
  it("never turns source HTML or script addresses into markup", () => {
    const c = html('<img src=x onerror=alert(1)> <script>alert(1)</script>\n[x](javascript:alert(1)) ![y](data:text/html,1) [z](//evil.example)')
    expect(c.querySelector("img, script, a")).toBeNull()
    expect(c.textContent).toContain("<script>alert(1)</script>")
  })

  it("renders the common syntax", () => {
    const c = html("# Title\n\nHello **bold** _it_ `a*b*c` ~~old~~\n\n> quoted\n\n---\n\n```js\nconst a = '**not bold**'\n```")
    expect(screen.getByRole("heading", { level: 2, name: "Title" })).toBeInTheDocument()
    expect(c.querySelector("strong")).toHaveTextContent("bold")
    expect(c.querySelector("em")).toHaveTextContent("it")
    expect(c.querySelector("p code")).toHaveTextContent("a*b*c")
    expect(c.querySelector("del")).toHaveTextContent("old")
    expect(c.querySelector("blockquote")).toHaveTextContent("quoted")
    expect(c.querySelector("hr")).not.toBeNull()
    expect(c.querySelector("pre")).toHaveTextContent("const a = '**not bold**'")
  })

  it("nests lists and keeps numbering", () => {
    const c = html("- one\n  - inner\n- two\n\n3. three\n4. four")
    expect(c.querySelectorAll("ul > li > ul > li")).toHaveLength(1)
    expect(c.querySelector("ol")).toHaveAttribute("start", "3")
    expect(c.querySelectorAll("ol > li")).toHaveLength(2)
  })

  it("keeps plain text written before Markdown support readable", () => {
    const c = html("First line\nSecond line\n\nsnake_case_name costs 5 * 3 * 2")
    expect(c.querySelectorAll("p")).toHaveLength(2)
    expect(c.querySelectorAll("br")).toHaveLength(1)
    expect(c.querySelector("em")).toBeNull()
  })

  it("opens external links in a new tab and links bare addresses", () => {
    html("[docs](https://example.com/a) and https://example.org/b.")
    expect(screen.getByRole("link", { name: "docs" })).toHaveAttribute("rel", expect.stringContaining("noopener"))
    expect(screen.getByRole("link", { name: "https://example.org/b" })).toHaveAttribute("href", "https://example.org/b")
  })

  it("stays fast on hostile input", () => {
    const t = performance.now()
    html("*".repeat(5000) + "[".repeat(5000) + "\n> ".repeat(2000) + "`".repeat(3000))
    html("**a ".repeat(3000))
    expect(performance.now() - t).toBeLessThan(3000)
  })

  it("accepts only harmless addresses", () => {
    expect(["https://a.b", "mailto:a@b.c", "/x", "#y"].map(safeHref)).not.toContain(null)
    expect(["javascript:x", " JaVaScript:x", "//e.x", "/\\e.x", "data:x", "vbscript:x"].map(safeHref)).toEqual([null, null, null, null, null, null])
  })
})
