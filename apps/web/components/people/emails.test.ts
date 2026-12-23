import { describe, it, expect } from "vitest"
import { decodeText, isEmail, parseCsv, parseEmailFile, parseEmails, readEmailFile } from "./emails"

describe("isEmail", () => {
  it.each(["a@b.co", "first.last+tag@sub.example.com", "o'neil@example.ie", "x_y@example-site.org", "jose@m\u00fcnchen.de", "a@xn--mnchen-3ya.de"])("accepts %s", (v) => expect(isEmail(v)).toBe(true))
  it.each([
    "", "plain", "@x.co", "a@", "a@localhost", "a@x.c", "a@x.123", "a b@x.co", "a@x .co", "a@@x.co", "a@x..co", ".a@x.co", "a.@x.co", "a..b@x.co", "a@-x.co", "a@x-.co", "a@x_y.co", "a@x.co.", "a,b@x.co", "a@1.2.3.4",
    `${"a".repeat(65)}@x.co`, `a@${"b".repeat(64)}.co`, `${"a".repeat(60)}@${Array(5).fill("b".repeat(50)).join(".")}.co`,
  ])("rejects %j", (v) => expect(isEmail(v)).toBe(false))
})

describe("parseEmails", () => {
  const valid = (t: string) => parseEmails(t).valid

  it("splits on new lines, commas, semicolons and spaces", () => {
    expect(valid("a@x.co\r\nb@x.co, c@x.co;d@x.co e@x.co\n\n\n;,f@x.co\r")).toEqual(["a@x.co", "b@x.co", "c@x.co", "d@x.co", "e@x.co", "f@x.co"])
  })

  it("lower-cases, removes repeats and counts them", () => {
    expect(parseEmails("Ada@X.co\nada@x.co\nADA@x.CO\nbob@x.co")).toEqual({ valid: ["ada@x.co", "bob@x.co"], invalid: [], duplicates: 2 })
  })

  it("reads addresses copied from a mail program", () => {
    expect(parseEmails('Ada Lovelace <ada@x.co>, "Hopper, Grace" <grace@x.co>; <bob@x.co>, mailto:eve@x.co')).toEqual({ valid: ["ada@x.co", "grace@x.co", "bob@x.co", "eve@x.co"], invalid: [], duplicates: 0 })
  })

  it("does not drop an address that stands next to a bracketed one", () => {
    expect(valid("bob@x.co Ada <ada@x.co>").sort()).toEqual(["ada@x.co", "bob@x.co"])
  })

  it("reports a broken address as a whole instead of guessing a different person", () => {
    expect(parseEmails("john doe@x.co\nada@x\nbob")).toEqual({ valid: [], invalid: ["john doe@x.co", "ada@x", "bob"], duplicates: 0 })
  })

  it("takes the address cells of rows copied from a spreadsheet and ignores the heading", () => {
    expect(parseEmails("Name\tEmail\nAda\tada@x.co\nBob\tbob@x\nEve\t\n")).toEqual({ valid: ["ada@x.co"], invalid: ["bob@x", "Eve"], duplicates: 0 })
  })

  it("strips invisible characters", () => {
    expect(valid("\uFEFFada@x.co\u200B\n\u00A0bob@x.co\u00A0")).toEqual(["ada@x.co", "bob@x.co"])
  })

  it("returns nothing for blank text", () => {
    expect(parseEmails(" \n ,;\t ")).toEqual({ valid: [], invalid: [], duplicates: 0 })
  })
})

describe("parseCsv", () => {
  it("handles quoted separators, doubled quotes, line breaks in quotes and blank lines", () => {
    expect(parseCsv('a,"b, c","d ""e"""\r\n\r\n"x\r\ny",,z', ",")).toEqual([["a", "b, c", 'd "e"'], ["x\r\ny", "", "z"]])
  })

  it("reads old Mac line endings", () => {
    expect(parseCsv("a,b\rc,d\r", ",")).toEqual([["a", "b"], ["c", "d"]])
  })

  it("keeps the remaining rows when a quote is never closed", () => {
    expect(parseCsv('"a,b\nc,d', ",")).toEqual([['"a', "b"], ["c", "d"]])
  })
})

describe("parseEmailFile", () => {
  const read = (t: string) => parseEmailFile(t)

  it("finds the email column by its heading, wherever it is", () => {
    expect(read("Name,E-mail Address,Team\nAda,ada@x.co,A\nBob,bob@x.co,B")).toEqual({ entries: ["ada@x.co", "bob@x.co"], missing: 0 })
  })

  it("reads semicolon files with a BOM, CRLF and quoted fields", () => {
    expect(read('\uFEFF"Name";"Email"\r\n"Lovelace, Ada";"ada@x.co"\r\n"Hopper; Grace";"grace@x.co"\r\n')).toEqual({ entries: ["ada@x.co", "grace@x.co"], missing: 0 })
  })

  it("reads tab separated files and honours a sep= line", () => {
    expect(read("name\temail\nAda\tada@x.co").entries).toEqual(["ada@x.co"])
    expect(read("sep=;\r\nname;email\r\nLovelace, Ada;ada@x.co").entries).toEqual(["ada@x.co"])
  })

  it("works without a heading row", () => {
    expect(read("Ada,ada@x.co\nBob,bob@x.co").entries).toEqual(["ada@x.co", "bob@x.co"])
    expect(read("ada@x.co\r\nbob@x.co\r\n").entries).toEqual(["ada@x.co", "bob@x.co"])
    expect(read("ada@x.co;bob@x.co;eve@x.co").entries).toEqual(["ada@x.co", "bob@x.co", "eve@x.co"])
  })

  it("prefers the plain email column over other headings that mention email", () => {
    expect(read("Email opt-in,Manager email,Email\nyes,boss@x.co,ada@x.co\nno,boss@x.co,bob@x.co").entries).toEqual(["ada@x.co", "bob@x.co"])
    expect(read("Email sent,Work email\nyes,ada@x.co").entries).toEqual(["ada@x.co"])
  })

  it("skips title rows above the heading", () => {
    expect(read("Export of 1 May\n\nName,Email\nAda,ada@x.co").entries).toEqual(["ada@x.co"])
  })

  it("keeps invalid values for the reader to see and counts rows without an address", () => {
    expect(read("name,email\nAda,ada@x.co\nBob,bob at x.co\nEve,\nMax")).toEqual({ entries: ["ada@x.co", "bob at x.co"], missing: 2 })
  })

  it("reads several addresses and display names inside one field", () => {
    expect(read('name,email\nAda,"ada@x.co; ada@y.co"\nBob,Bob <bob@x.co>').entries).toEqual(["ada@x.co", "ada@y.co", "bob@x.co"])
  })

  it("finds nothing in a file without addresses", () => {
    expect(read("name,phone\nAda,123").entries).toEqual([])
    expect(read("").entries).toEqual([])
  })

  it("copes with a large file", () => {
    const rows = Array.from({ length: 20_000 }, (_, i) => `Person ${i},p${i}@example.com`).join("\n")
    const { entries } = read(`name,email\n${rows}`)
    expect(entries).toHaveLength(20_000)
    expect(parseEmails(entries.join("\n")).valid).toHaveLength(20_000)
  })
})

describe("reading files", () => {
  it("decodes UTF-16 text saved by Excel", () => {
    const text = "\uFEFFname\temail\r\nAda\tada@x.co"
    const bytes = new Uint8Array(text.length * 2)
    for (let i = 0; i < text.length; i++) { bytes[i * 2] = text.charCodeAt(i) & 0xff; bytes[i * 2 + 1] = text.charCodeAt(i) >> 8 }
    expect(parseEmailFile(decodeText(bytes)).entries).toEqual(["ada@x.co"])
  })

  it("explains files it cannot use", async () => {
    await expect(readEmailFile(new File([new Uint8Array([0x50, 0x4b, 3, 4])], "people.xlsx"))).rejects.toThrow(/Save it as CSV/)
    await expect(readEmailFile(new File(["name\nAda"], "a.csv"))).rejects.toThrow(/No email addresses/)
    await expect(readEmailFile(new File([], "empty.csv"))).rejects.toThrow(/No email addresses/)
    await expect(readEmailFile(new File(["a".repeat(1024 * 1024 + 1)], "big.csv"))).rejects.toThrow(/larger than 1 MB/)
  })
})
