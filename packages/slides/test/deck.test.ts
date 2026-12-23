import assert from "node:assert/strict"
import { test } from "node:test"
import { BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1"
import { readDeck } from "../src/deck.ts"
import { player } from "../src/frame.ts"

const signal = new AbortController().signal
const file = { name: "talk.html", size: 100, url: async () => "https://example.test/signed" }

test("the player is a static, isolated frame; only its ancestor policy changes for a relay", () => {
  const local = player()
  const relay = player("https://shell.test")
  assert.ok(local.kind === "html" && relay.kind === "html")
  assert.equal(local.body, relay.body)
  assert.equal(local.headers?.["X-Frame-Options"], "SAMEORIGIN")
  assert.equal(relay.headers?.["X-Frame-Options"], undefined)
  for (const response of [local, relay]) {
    const policy = response.headers?.["Content-Security-Policy"]
    assert.ok(typeof policy === "string")
    const rules = policy.split("; ")
    assert.ok(rules.includes("sandbox allow-scripts"))
    assert.ok(rules.includes("default-src 'none'"))
    assert.ok(rules.includes("script-src 'unsafe-inline'"))
    assert.ok(rules.includes("form-action 'none'"))
    assert.equal(
      rules.at(-1),
      response === local ? "frame-ancestors 'self'" : "frame-ancestors 'self' https://shell.test",
    )
  }
})

test("rejects source Markdown before requesting a download", async () => {
  const source = { ...file, name: "slides.md", url: () => assert.fail("Unexpected request") }
  assert.deepEqual(await readDeck(source, BACKGROUND_CONTEXT, signal), { error: "invalid" })
})

test("ordinary HTML and multi-file builds are not played", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(
        '<script type="module" src="/assets/app.js"></script><div data-slidev-export-hide></div>',
      ),
  )
  assert.deepEqual(await readDeck(file, BACKGROUND_CONTEXT, signal), { error: "invalid" })
})

test("stops streaming if a file grows beyond the limit after selection", async (t) => {
  let cancelled = false
  const chunk = new Uint8Array(1024 * 1024)
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(
        new ReadableStream({
          pull(controller) {
            controller.enqueue(chunk)
          },
          cancel() {
            cancelled = true
          },
        }),
      ),
  )
  assert.deepEqual(await readDeck(file, BACKGROUND_CONTEXT, signal), { error: "large" })
  assert.equal(cancelled, true)
})
