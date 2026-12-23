import { createHmac } from "node:crypto"
import { createRequire } from "node:module"
import vm from "node:vm"
import { describe, expect, it } from "vitest"
import { VERIFY_FUNCTION } from "./verify-example"

type Verify = (rawBody: string | Buffer, header: string | undefined, secret: string) => boolean
const verify = vm.runInThisContext(`(function (require) { ${VERIFY_FUNCTION}\nreturn isValidSignature })`)(createRequire(import.meta.url)) as Verify

const secret = "whsec_0123abcd"
const body = JSON.stringify({ id: "e1", type: "course.completed", data: { name: "Zoë" } })
/** Same construction as `signature()` in apps/api/src/webhooks/webhooks.service.ts. */
const sign = (t: number, b = body, key = secret) => `t=${t},v1=${createHmac("sha256", key).update(`${t}.${b}`).digest("hex")}`
const now = () => Math.floor(Date.now() / 1000)

describe("documented signature check", () => {
  it("accepts a fresh, correctly signed body as text and as bytes", () => {
    expect(verify(body, sign(now()), secret)).toBe(true)
    expect(verify(Buffer.from(body), sign(now()), secret)).toBe(true)
  })
  it.each([
    ["a changed body", () => verify(body + " ", sign(now()), secret)],
    ["another secret", () => verify(body, sign(now()), "whsec_other")],
    ["the secret without its prefix", () => verify(body, sign(now()), secret.replace("whsec_", ""))],
    ["an old timestamp", () => verify(body, sign(now() - 3600), secret)],
    ["a missing header", () => verify(body, undefined, secret)],
    ["a malformed header", () => verify(body, "t=1,v1=zz", secret)],
  ])("refuses %s", (_, run) => expect(run()).toBe(false))
})
