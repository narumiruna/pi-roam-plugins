import assert from "node:assert/strict"
import { once } from "node:events"
import { existsSync } from "node:fs"
import { createServer } from "node:http"
import { type TestContext, test } from "node:test"
import { chromium } from "playwright"
import { BrowserEngine } from "../src/engine.ts"
import type { Command } from "../src/protocol.ts"

const main = { conversation: "session:main", agent: true }
const person = { ...main, agent: false }
const other = { ...main, conversation: "session:reviewer" }

test("opening a pane, denying a command and pausing never require a running browser", async (t) => {
  const launch = t.mock.method(chromium, "launch", async () => {
    throw new Error("unexpected launch")
  })
  const engine = new BrowserEngine(chromium)
  t.after(() => engine.close())
  const state = async () => (await engine.run(person, { action: "state" })).state
  assert.deepEqual((await state())?.tabs, [])
  for (const url of [
    "file:///tmp/report",
    "javascript:alert(1)",
    "data:,test",
    "https://user:pass@example.org",
  ]) {
    await assert.rejects(engine.run(main, { action: "navigate", url }), /HTTP/)
  }
  await engine.run(person, { action: "pause" })
  assert.equal((await state())?.control, "paused")
  await assert.rejects(engine.run(main, { action: "resume" }), /reserved/)
  await assert.rejects(engine.run(main, { action: "state" }), /reserved/)
  await assert.rejects(engine.run(main, { action: "preview", x: 20, y: 20 }), /reserved/)
  await assert.rejects(engine.run(main, { action: "new" }), /paused/)
  assert.deepEqual((await engine.run(other, { action: "tabs" })).result, {
    ...(await state()),
    control: "agent",
  })
  await engine.run(person, { action: "resume" })
  assert.equal((await state())?.control, "idle")
  assert.equal(launch.mock.callCount(), 0)
})

const realBrowser = {
  skip: !existsSync(chromium.executablePath()) && "Install Playwright Chromium to run this test.",
  timeout: 30000,
}

async function fixture(t: TestContext, idleMs?: number) {
  const site = createServer((request, response) => {
    response.setHeader("Content-Type", "text/html; charset=utf-8")
    response.end(`<!doctype html><title>Test</title>
      <button id="set" style="width:120px;height:40px" onclick="document.cookie='color=blue;max-age=600'">Save</button>
      <input aria-label="Name"><p>${request.headers.cookie || "empty"}</p>
      <script>console.log(location.pathname)</script>`)
  })
  site.listen(0, "127.0.0.1")
  await once(site, "listening")
  const address = site.address()
  assert.ok(address && typeof address !== "string")
  const url = `http://127.0.0.1:${address.port}/`
  const engine = new BrowserEngine(chromium, idleMs)
  t.after(async () => {
    await engine.close()
    await site[Symbol.asyncDispose]()
  })
  const run = (command: Command, scope = main) => engine.run(scope, command)
  const state = async () => {
    const { state } = await run({ action: "state" }, person)
    assert.ok(state)
    return state
  }
  return { engine, run, state, url }
}

test(
  "tabs share cookies only in one conversation and closing the last tab clears them",
  realBrowser,
  async (t) => {
    const { engine, run, state, url } = await fixture(t)
    const read = async (scope = main) => String((await run({ action: "read" }, scope)).result)
    await run({ action: "navigate", url })
    const first = (await state()).active
    await run({ action: "click", selector: "#set" })
    await run({ action: "new", url })
    const second = (await state()).active
    assert.notEqual(first, second)
    assert.match(await read(), /color=blue/)
    await assert.rejects(
      engine.run(person, { action: "type", text: "stale" }, first),
      /active tab changed/,
    )
    await run({ action: "new", url }, other)
    await assert.rejects(run({ action: "switch", tab: first }, other), /not found/)
    assert.match(await read(other), /empty/)
    await run({ action: "close", tab: second })
    assert.equal((await state()).active, first)
    await run({ action: "close", tab: first })
    assert.deepEqual((await state()).tabs, [])
    await run({ action: "navigate", url })
    assert.match(await read(), /empty/)
  },
)

test(
  "a pause interrupts Pi, keeps manual input working and discards private diagnostics",
  realBrowser,
  async (t) => {
    const { run, state, url } = await fixture(t)
    await run({ action: "navigate", url })
    const pending = assert.rejects(run({ action: "click", selector: "#missing" }), /paused/)
    assert.equal((await state()).control, "agent")
    await run({ action: "pause" }, person)
    await pending
    await assert.rejects(run({ action: "screenshot" }), /paused/)
    await run({ action: "navigate", url: `${url}private` }, person)
    const logs = async (scope = main) =>
      String((await run({ action: "diagnostics", panel: "console" }, scope)).result)
    assert.match(await logs(person), /private/)
    await run({ action: "navigate", url: `${url}?token=secret#part` }, person)
    await run({ action: "resume" }, person)
    assert.doesNotMatch(await logs(), /private/)
    await run({ action: "fill", selector: "input", text: "Pi" })
    await run({ action: "type", text: "，你好" }, person)
    assert.match(String((await run({ action: "read" })).result), /Pi，你好/)
    const preview = await run({ action: "preview", x: 20, y: 20 }, person)
    const { annotation, target } = await run({ action: "annotate", x: 20, y: 20 }, person)
    assert.ok(annotation)
    assert.deepEqual(preview, { target: { label: "button#set", region: annotation.region } })
    assert.deepEqual(target, preview.target)
    assert.equal(annotation.url, url)
    assert.equal(annotation.region.width, 120)
    assert.match(annotation.element ?? "", /#set/)
    assert.match(annotation.screenshot, /^\/9j\//)
    assert.match((await run({ action: "screenshot" })).screenshot ?? "", /^\/9j\//)
  },
)

test(
  "watching the pane does not prevent idle disposal or release a pause",
  realBrowser,
  async (t) => {
    const { run, state, url } = await fixture(t, 1200)
    await run({ action: "navigate", url })
    await run({ action: "pause" }, person)
    assert.equal((await state()).tabs.length, 1)
    while ((await state()).active) await new Promise((resolve) => setTimeout(resolve, 100))
    assert.equal((await state()).control, "paused")
    await assert.rejects(run({ action: "new" }), /paused/)
  },
)
