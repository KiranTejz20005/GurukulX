import { describe, it, expect } from "vitest"
import { MAX_UPLOAD_BYTES, validateMediaFile, withKnownType } from "./media-validation"

describe("validateMediaFile", () => {
  it("accepts allowed types", () => {
    expect(validateMediaFile({ name: "a.png", type: "image/png", size: 10 })).toBeNull()
    expect(validateMediaFile({ name: "notes.md", type: "", size: 10 })).toBeNull()
  })
  it("rejects disallowed types, empty and oversized files", () => {
    expect(validateMediaFile({ name: "x.exe", type: "application/x-msdownload", size: 10 })).toMatch(/not allowed/)
    expect(validateMediaFile({ name: "e.png", type: "image/png", size: 0 })).toMatch(/empty/)
    expect(validateMediaFile({ name: "big.mp4", type: "video/mp4", size: MAX_UPLOAD_BYTES + 1 })).toMatch(/larger than/)
  })
  it("accepts only videos for a video lesson", () => {
    expect(validateMediaFile({ name: "a.png", type: "image/png", size: 10 }, { videoOnly: true })).toMatch(/not a video/)
    expect(validateMediaFile({ name: "a.mp4", type: "video/mp4", size: 10 }, { videoOnly: true })).toBeNull()
  })
  it("gives Markdown files the type the API expects", () => {
    expect(withKnownType(new File(["x"], "notes.md")).type).toBe("text/markdown")
    const png = new File(["x"], "a.png", { type: "image/png" })
    expect(withKnownType(png)).toBe(png)
  })
})
