import { describe, it, expect } from "vitest"
import { MAX_UPLOAD_BYTES, validateMediaFile } from "./media-validation"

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
})
