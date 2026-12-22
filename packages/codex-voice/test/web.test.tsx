import assert from "node:assert/strict"
import { type TestContext, test } from "node:test"
import { allow, constant, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1"
import { ids, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing"
import { insertText, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page"
import { Composer } from "@earendil-works/pi-roam/v1/web/transcript"
import { waitFor } from "@testing-library/dom"
import { RATE, Voice } from "../src/own.ts"
import voiceWeb from "../web.tsx"

const session = ids.session("voice")
const where = { workspace: session, session, conversation: ROOT_CONVERSATION }
const provider = ids.thing("codex")
const start = "Dictate with Codex Voice"
const stop = "Stop and transcribe"

class FakeRecorder {
  state = "inactive"
  onstart?: () => void
  onstop?: () => void
  ondataavailable?: (event: { data: Blob }) => void
  start() {
    this.state = "recording"
    this.onstart?.()
  }
  stop() {
    this.state = "inactive"
    this.ondataavailable?.({ data: new Blob(["clip"]) })
    this.onstop?.()
  }
}

class FakeDecoder {
  async decodeAudioData() {
    return {
      length: RATE,
      numberOfChannels: 1,
      getChannelData: () => new Float32Array(RATE).fill(-0.5),
    }
  }
}

async function composer(t: TestContext) {
  const page = await pageStandIns(
    {
      as: { person: ids.person("owner"), name: "Owner", owner: true },
      builtIns: ["commands", "things", "transcript", "mentions", "preferences"],
      facets: [{ name: "narumiruna.codex-voice", facet: voiceWeb }],
      serve: [
        {
          serve(host) {
            host.serve(
              Voice,
              (params) => ({
                prepare: async () => {
                  assert.deepEqual(params, { workspace: session, agents: "own" })
                  return provider
                },
                uploadUrl: async (id) => {
                  assert.equal(id, provider)
                  return "/test/voice"
                },
                transcribe: async () => assert.fail("audio must not travel over the page socket"),
              }),
              { admit: () => constant(allow({})) },
            )
          },
        },
      ],
    },
    context,
  )
  t.after(() => page.close(context))
  const track = { stop: t.mock.fn() }
  const mediaDevices = { getUserMedia: async () => ({ getTracks: () => [track] }) }
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: mediaDevices })
  Object.assign(globalThis, { MediaRecorder: FakeRecorder, OfflineAudioContext: FakeDecoder })
  t.after(() => {
    Reflect.deleteProperty(navigator, "mediaDevices")
    Reflect.deleteProperty(globalThis, "MediaRecorder")
    Reflect.deleteProperty(globalThis, "OfflineAudioContext")
  })
  const send = t.mock.fn(async () => {})
  page.render(<Composer draft="voice" where={where} send={send} slots={["controls"]} />)
  const button = (name: string) => page.screen.findByRole("button", { name })
  await button(start)
  const field = page.screen.getByRole("textbox")
  await page.user.click(field)
  insertText(field, "Existing")
  return { page, button, field, track, send, mediaDevices }
}

test("F8 starts, Enter inserts a transcript without sending, and Escape discards a second take", async (t) => {
  const { page, button, field, track, send } = await composer(t)
  const upload = t.mock.method(globalThis, "fetch", async () => Response.json({ text: "語音輸入" }))
  await page.user.keyboard("{F8}")
  await button(stop)
  assert.equal(upload.mock.callCount(), 0)
  await page.user.keyboard("{Enter}")
  await button(start)
  assert.equal(send.mock.callCount(), 0)
  assert.match(field.textContent, /Existing\s*語音輸入/)
  assert.equal(track.stop.mock.callCount(), 1)
  const [url, init] = upload.mock.calls[0].arguments
  assert.equal(url, "/test/voice")
  assert.equal(init?.method, "PUT")
  assert.ok(init?.body instanceof Uint8Array)
  assert.equal(init.body.byteLength, 2 * RATE)
  assert.deepEqual([init.body[0], init.body[1]], [0, 192])
  await page.user.click(await button(start))
  await button(stop)
  await page.user.keyboard("{Escape}")
  await button(start)
  assert.equal(track.stop.mock.callCount(), 2)
  assert.equal(upload.mock.callCount(), 1)
  assert.equal(send.mock.callCount(), 0)
})

test("cancel while permission is pending releases the late stream; late replies cannot change a draft", async (t) => {
  const { page, button, field, track, mediaDevices } = await composer(t)
  const permission = Promise.withResolvers<Awaited<ReturnType<typeof mediaDevices.getUserMedia>>>()
  const mic = t.mock.method(mediaDevices, "getUserMedia", () => permission.promise)
  const response = Promise.withResolvers<Response>()
  const upload = t.mock.method(globalThis, "fetch", () => response.promise)
  await page.user.click(await button(start))
  await waitFor(() => assert.equal(mic.mock.callCount(), 1))
  await page.user.click(await button("Cancel dictation"))
  permission.resolve({ getTracks: () => [track] })
  await waitFor(() => assert.equal(track.stop.mock.callCount(), 1))
  assert.equal(upload.mock.callCount(), 0)
  await page.user.click(await button(start))
  await button(stop)
  await page.user.keyboard("{F8}")
  await waitFor(() => assert.equal(upload.mock.callCount(), 1))
  await page.user.click(await button("Cancel dictation"))
  assert.equal(upload.mock.calls[0].arguments[1]?.signal?.aborted, true)
  response.resolve(Response.json({ text: "late" }))
  await button(start)
  assert.equal(field.textContent, "Existing")
})

test("silent audio stays local, and leaving the page stops a live microphone", async (t) => {
  const { page, button, field, track } = await composer(t)
  const upload = t.mock.method(globalThis, "fetch", async () => assert.fail("unexpected upload"))
  t.mock.method(FakeDecoder.prototype, "decodeAudioData", async () => ({
    length: RATE,
    numberOfChannels: 1,
    getChannelData: () => new Float32Array(RATE),
  }))
  await page.user.click(await button(start))
  await page.user.click(await button(stop))
  assert.match((await page.screen.findByRole("alert")).textContent, /No speech/)
  assert.equal(track.stop.mock.callCount(), 1)
  await page.user.click(await button(start))
  await button(stop)
  window.dispatchEvent(new window.Event("pagehide"))
  await button(start)
  assert.equal(track.stop.mock.callCount(), 2)
  assert.equal(upload.mock.callCount(), 0)
  assert.equal(field.textContent, "Existing")
})

test("microphone errors are visible and preserve the draft", async (t) => {
  const { page, button, field, mediaDevices } = await composer(t)
  t.mock.method(mediaDevices, "getUserMedia", async () => {
    throw new Error("private detail")
  })
  await page.user.click(await button(start))
  const alert = await page.screen.findByRole("alert")
  assert.match(alert.textContent, /Check microphone access/)
  assert.doesNotMatch(alert.textContent, /private detail/)
  assert.equal(field.textContent, "Existing")
  await page.user.click(await button("Dismiss"))
})
