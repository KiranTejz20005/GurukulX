/** Shown on the webhooks page and executed by verify-example.test.ts, so the documentation cannot drift from the signature format. */
export const VERIFY_FUNCTION = `const crypto = require('node:crypto')

// rawBody is the request body exactly as received, before JSON parsing.
function isValidSignature(rawBody, header, secret) {
  const match = /^t=(\\d+),v1=([0-9a-f]{64})$/.exec(header || '')
  if (!match) return false
  const [, timestamp, received] = match
  // Refuse requests signed more than 5 minutes ago.
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false
  const expected = crypto
    .createHmac('sha256', secret)
    .update(timestamp + '.')
    .update(rawBody)
    .digest()
  return crypto.timingSafeEqual(Buffer.from(received, 'hex'), expected)
}`

export const EXPRESS_USAGE = `const express = require('express')
const app = express()

app.post('/hooks', express.raw({ type: 'application/json' }), (req, res) => {
  const signature = req.get('X-GurukulX-Signature')
  if (!isValidSignature(req.body, signature, process.env.WEBHOOK_SECRET)) {
    return res.sendStatus(401)
  }
  const event = JSON.parse(req.body.toString('utf8'))
  res.sendStatus(204) // answer first, then do slow work
  console.log(event.id, event.type)
})

app.listen(4000)`

export const NODE_EXAMPLE = `${VERIFY_FUNCTION}\n\n${EXPRESS_USAGE}\n`
