import assert from "node:assert/strict"
import { test } from "node:test"
import { MAX_BYTES, RATE } from "../src/own.ts"
import { transcribe } from "../src/transcribe.ts"

const claim = { "https://api.openai.com/auth": { chatgpt_account_id: "account" } }
const auth = { apiKey: `test.${Buffer.from(JSON.stringify(claim)).toString("base64url")}.token` }
const audio = new Uint8Array(RATE).fill(1)
const signal = new AbortController().signal

test("invalid audio, unsafe destinations, malformed credentials and cancellation never upload", async (t) => {
  const request = t.mock.method(globalThis, "fetch", async () => assert.fail("unexpected request"))
  for (const size of [RATE - 2, RATE + 1, MAX_BYTES + 2]) {
    assert.deepEqual(await transcribe(new Uint8Array(size), auth, signal), { error: "invalidClip" })
  }
  assert.deepEqual(await transcribe(new Uint8Array(RATE), auth, signal), { error: "noSpeech" })
  for (const bad of [
    { apiKey: "not-a-token" },
    { apiKey: "a.e30.b" },
    { ...auth, baseUrl: "https://example.org" },
  ]) {
    assert.deepEqual(await transcribe(audio, bad, signal), { error: "login" })
  }
  assert.deepEqual(await transcribe(audio, auth, AbortSignal.abort()), { error: "timeout" })
  assert.equal(request.mock.callCount(), 0)
})

test("ChatGPT errors are sanitized, and oversized or malformed replies cannot become drafts", async (t) => {
  const cases = [
    [new Response("private", { status: 401 }), "login"],
    [new Response("private", { status: 403 }), "denied"],
    [new Response("private", { status: 429 }), "quota"],
    [new Response("private", { status: 500 }), "failed"],
    [new Response("not json"), "failed"],
    [Response.json({ text: "  \n\t" }), "noSpeech"],
    [Response.json({ text: "unsafe\u0007" }), "failed"],
    [Response.json({ text: "x".repeat(65536) }), "failed"],
  ] as const
  const request = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("private")
  })
  assert.deepEqual(await transcribe(audio, auth, signal), { error: "failed" })
  for (const [response, error] of cases) {
    request.mock.mockImplementationOnce(async () => response)
    assert.deepEqual(await transcribe(audio, auth, signal), { error })
  }
})
