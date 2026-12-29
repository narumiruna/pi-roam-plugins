import assert from "node:assert/strict"
import { afterEach, it } from "node:test"
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1"
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page"
import { fireEvent, waitFor } from "@testing-library/dom"
import { BrowserPane } from "../src/pane.tsx"
import type { Annotation, BrowserState, Command, Reply } from "../src/protocol.ts"
import browserWeb from "../web.tsx"

let page: PageStandIns
afterEach(async () => {
  await page.close(context)
  assert.deepEqual(page.errors, [])
})

const viewport = { width: 800, height: 400 }
const url = "http://localhost:3000/"
const initial: BrowserState = {
  tabs: [{ id: "1", title: "Example", url }],
  active: "1",
  fitPane: true,
  viewport,
  control: "agent",
  frame: new Uint8Array([0xff, 0xd8]),
  revision: 7,
}

async function render(preview?: () => Promise<Reply>) {
  page = await pageStandIns({}, context)
  const commands: Command[] = []
  const batches: { notes: Annotation[]; message: string }[] = []
  const state = { ...initial }
  async function run(command: Command): Promise<Reply> {
    if (command.action === "state")
      return {
        state: { ...state, frame: command.since === state.revision ? undefined : state.frame },
      }
    commands.push(command)
    switch (command.action) {
      case "pause":
        state.control = "paused"
        break
      case "resume":
        state.control = "idle"
        break
      case "resize":
        state.fitPane = false
        state.viewport = { width: command.width, height: command.height }
        break
      case "diagnostics":
        return { result: [`entry: ${command.panel}`] }
      case "inspect":
        return { result: "<h1>Title</h1>" }
      case "preview":
        return preview?.() ?? {}
      case "annotate": {
        const { x, y, width = 10, height = 10 } = command
        return {
          annotation: {
            url,
            viewport,
            screenshot: "AAAA",
            comment: "",
            region: { x, y, width, height },
          },
        }
      }
    }
    return {}
  }
  page.render(
    <BrowserPane
      run={run}
      send={async (notes, message) => {
        batches.push({ notes, message })
      }}
    />,
  )
  const surface = await page.screen.findByRole("application")
  surface.getBoundingClientRect = () => new DOMRect(10, 20, 400, 200)
  function select(x: number, y: number, x2 = x, y2 = y) {
    fireEvent.pointerDown(surface, { clientX: x, clientY: y })
    fireEvent.pointerUp(surface, { clientX: x2, clientY: y2 })
  }
  return { commands, batches, surface, select, state }
}

async function click(name: string) {
  await page.user.click(await page.screen.findByRole("button", { name }))
}

it("leaves Pi's hover alone while it acts; forwards scaled clicks, text, keys and scroll without pausing it", async () => {
  const { commands, surface, select, state } = await render()
  fireEvent.pointerMove(surface, { clientX: 30, clientY: 40 })
  await page.screen.findByText("Pi is using this browser")
  assert.equal(commands.length, 0)
  select(50, 90)
  state.control = "idle"
  await page.screen.findByText("You and Pi share this browser")
  assert.match(page.screen.getByAltText("Browser page").getAttribute("src") ?? "", /^blob:/)
  fireEvent.pointerMove(surface, { clientX: 75, clientY: 87 })
  fireEvent.pointerMove(surface, { clientX: 78, clientY: 89 })
  fireEvent.keyDown(surface, { key: "x" })
  fireEvent.keyDown(surface, { key: "Enter" })
  fireEvent.wheel(surface, { clientX: 60, clientY: 120, deltaY: 40 })
  await click("Pause Pi")
  await page.screen.findByText("Pi is paused")
  await click("Resume")
  await page.screen.findByText("You and Pi share this browser")
  assert.deepEqual(commands, [
    { action: "mouse", event: "down", x: 80, y: 140, button: "left" },
    { action: "mouse", event: "up", x: 80, y: 140, button: "left" },
    { action: "mouse", event: "move", x: 136, y: 138, button: "left" },
    { action: "type", text: "x" },
    { action: "key", key: "Enter" },
    { action: "scroll", x: 100, y: 200, dx: 0, dy: 40 },
    { action: "pause" },
    { action: "resume" },
  ])
})

/** Touches the page as fingers do. The stage takes them, so its size and the page's are what jsdom lacks. */
async function fingers(surface: HTMLElement) {
  // A finger never lands before the page's effects ran.
  await new Promise((resolve) => setTimeout(resolve, 20))
  const screen = surface.parentElement
  const stage = screen?.parentElement
  assert.ok(screen && stage)
  const size = (element: HTMLElement, names: string[]) => {
    Object.defineProperty(element, names[0], { value: 400 })
    Object.defineProperty(element, names[1], { value: 200 })
  }
  size(surface, ["offsetWidth", "offsetHeight"])
  size(stage, ["clientWidth", "clientHeight"])
  stage.getBoundingClientRect = () => new DOMRect(10, 20, 400, 200)
  const touch = (id: number, x: number, y: number) => ({
    pointerId: id,
    pointerType: "touch",
    clientX: x,
    clientY: y,
  })
  return {
    screen,
    down: (id: number, x: number, y: number) => fireEvent.pointerDown(surface, touch(id, x, y)),
    move: (id: number, x: number, y: number) => fireEvent.pointerMove(surface, touch(id, x, y)),
    up: (id: number, x: number, y: number) => fireEvent.pointerUp(surface, touch(id, x, y)),
  }
}

it("a finger's tap clicks, its drag scrolls the page and never presses the mouse", async () => {
  const { commands, surface } = await render()
  const { down, move, up } = await fingers(surface)
  down(1, 50, 90)
  move(1, 53, 92)
  assert.equal(commands.length, 0)
  up(1, 53, 92)
  await waitFor(() => assert.equal(commands.length, 2))
  down(1, 110, 120)
  move(1, 110, 100)
  move(1, 110, 80)
  await new Promise((resolve) => setTimeout(resolve, 80))
  up(1, 110, 80)
  await click("Pause Pi")
  await page.screen.findByText("Pi is paused")
  await click("Resume")
  await page.screen.findByText("You and Pi share this browser")
  assert.deepEqual(commands, [
    { action: "mouse", event: "down", x: 80, y: 140, button: "left" },
    { action: "mouse", event: "up", x: 80, y: 140, button: "left" },
    { action: "scroll", x: 200, y: 200, dx: -0, dy: 40 },
    { action: "pause" },
    { action: "resume" },
  ])
})

it("a flicked page coasts until a touch anywhere", async () => {
  const { commands, surface } = await render()
  const { down, move, up } = await fingers(surface)
  down(1, 110, 200)
  for (let y = 180; y >= 60; y -= 20) {
    move(1, 110, y)
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  up(1, 110, 60)
  const lifted = commands.length
  await waitFor(() => assert.ok(commands.length > lifted + 2))
  await click("Pause Pi")
  await page.screen.findByText("Pi is paused")
  await new Promise((resolve) => setTimeout(resolve, 300))
  assert.equal(commands.at(-1)?.action, "pause")
})

it("a finger held still presses the mouse, so a drag from there selects or moves", async () => {
  const { commands, surface } = await render()
  const { down, move, up } = await fingers(surface)
  down(1, 50, 90)
  await waitFor(() => assert.ok(commands.some((c) => c.action === "mouse" && c.event === "down")))
  move(1, 110, 90)
  up(1, 110, 90)
  await waitFor(() =>
    assert.deepEqual(commands.at(-1), {
      action: "mouse",
      event: "up",
      x: 200,
      y: 140,
      button: "left",
    }),
  )
  assert.equal(
    commands.some((c) => c.action === "scroll"),
    false,
  )
})

it("two fingers zoom the pane alone, also while annotating", async () => {
  const { commands, surface } = await render()
  const { screen, down, move, up } = await fingers(surface)
  down(1, 160, 120)
  down(2, 260, 120)
  move(1, 110, 120)
  move(2, 310, 120)
  up(2, 310, 120)
  up(1, 110, 120)
  await waitFor(() => assert.match(screen.style.transform, /scale\(2\)/))
  assert.equal(commands.length, 0)
  await page.screen.findByText("Pi is using this browser")
  await click("Annotate")
  down(1, 110, 120)
  down(2, 310, 120)
  move(1, 185, 120)
  move(2, 235, 120)
  up(1, 185, 120)
  move(2, 300, 180)
  up(2, 300, 180)
  await waitFor(() => assert.equal(screen.style.transform, ""))
  assert.equal(
    commands.some((c) => c.action === "annotate"),
    false,
  )
})

it("previews scaled targets without clicking the page and drops late highlights after leaving", async () => {
  const late = Promise.withResolvers<Reply>()
  const region = { x: 20, y: 40, width: 120, height: 56 }
  let lookups = 0
  const { commands, surface, state } = await render(async () => {
    lookups++
    return lookups === 1 ? { target: { label: "button#save", region } } : late.promise
  })
  await click("Annotate")
  fireEvent.pointerMove(surface, { clientX: 30, clientY: 50 })
  await page.screen.findByText("button#save")
  assert.deepEqual(commands, [{ action: "preview", x: 40, y: 60 }])
  state.revision++
  state.frame = new Uint8Array([0xff, 0xd8])
  await waitFor(() => assert.equal(lookups, 2))
  fireEvent.pointerOut(surface)
  await waitFor(() => assert.ok(!page.screen.queryByText("button#save")))
  late.resolve({ target: { label: "p.late", region } })
  await click("Annotate")
  assert.equal(page.screen.queryByText("p.late"), null)
  assert.equal(page.screen.queryByLabelText("Comment"), null)
  assert.ok(commands.every((c) => c.action === "preview"))
})

it("treats a tap with slight movement on a scaled page as a single element pick", async () => {
  const { surface, commands } = await render()
  const { down, move, up } = await fingers(surface)
  await click("Annotate")
  down(1, 30, 40)
  move(1, 32, 42)
  up(1, 32, 42)
  await page.screen.findByLabelText("Comment")
  assert.deepEqual(commands, [{ action: "annotate", x: 44, y: 44 }])
})

it("stages, edits and removes notes, then sends one batch with the selected region and screenshot", async () => {
  const { select, batches, commands } = await render()
  await click("Annotate")
  select(30, 40)
  await page.user.type(await page.screen.findByLabelText("Comment"), "Remove this")
  await click("Save comment")
  select(100, 110, 40, 60)
  await page.user.type(await page.screen.findByLabelText("Comment"), "Update")
  await click("Save comment")
  await click("Delete comment 1")
  await click("Edit comment 1")
  await page.user.type(await page.screen.findByLabelText("Comment"), " colors")
  await click("Save comment")
  await page.user.type(await page.screen.findByLabelText("Message to Pi"), "Please fix")
  assert.equal(batches.length, 0)
  assert.deepEqual(
    commands.filter((c) => c.action === "annotate"),
    [
      { action: "annotate", x: 40, y: 40 },
      { action: "annotate", x: 60, y: 80, width: 120, height: 100 },
    ],
  )
  await click("Send to Pi")
  assert.deepEqual(batches, [
    {
      notes: [
        {
          url,
          viewport,
          screenshot: "AAAA",
          comment: "Update colors",
          region: { x: 60, y: 80, width: 120, height: 100 },
        },
      ],
      message: "Please fix",
    },
  ])
  assert.equal(
    commands.some((c) => c.action === "mouse" || c.action === "resume"),
    false,
  )
})

it("navigates local sites, rotates a mobile viewport and inspects without clicking", async () => {
  const { commands, select } = await render()
  const address = page.screen.getByLabelText("Address")
  await page.user.clear(address)
  await page.user.type(address, "localhost:4000/path{Enter}")
  await waitFor(() =>
    assert.ok(
      commands.some((c) => c.action === "navigate" && c.url === "http://localhost:4000/path"),
    ),
  )
  await click("Responsive mode")
  await click("Mobile")
  await page.screen.findByText("390 × 844")
  await click("Rotate")
  await page.screen.findByText("844 × 390")
  await click("Developer tools")
  await page.screen.findByText("entry: console")
  await click("Network")
  await page.screen.findByText("entry: network")
  await click("Elements")
  select(210, 120)
  await page.screen.findByText("<h1>Title</h1>")
  assert.deepEqual(commands.at(-1), { action: "inspect", x: 422, y: 195 })
})

it("records viewed pages once, searches titles and paths, and opens history in a new tab", async () => {
  const { state, commands } = await render()
  await click("History")
  await page.screen.findByTitle(`Open ${url} in a new tab`)
  const second = "https://example.org/guide"
  state.tabs = [{ id: "1", title: "", url: `${second}?code=private#fragment` }]
  const entry = await page.screen.findByTitle(`Open ${second} in a new tab`)
  state.tabs = [{ ...state.tabs[0], title: "Loading" }]
  await page.screen.findByRole("button", { name: "Remove Loading" })
  state.tabs = [{ ...state.tabs[0], title: "Reference" }]
  await waitFor(() => assert.ok(entry.textContent?.includes("Reference")))
  assert.doesNotMatch(entry.textContent, /private|fragment/)
  const search = page.screen.getByRole("searchbox", { name: "Search history" })
  await page.user.type(search, "reFeR")
  assert.ok(!page.screen.queryByText(url))
  await page.user.clear(search)
  await page.user.type(search, "GUIDE")
  await page.user.click(page.screen.getByTitle(`Open ${second} in a new tab`))
  await waitFor(() => assert.deepEqual(commands, [{ action: "new", url: second }]))
  assert.ok(!page.screen.queryByRole("searchbox"))

  state.tabs = initial.tabs
  await page.screen.findByRole("button", { name: "Example" })
  await click("History")
  assert.deepEqual(
    page.screen.getAllByTitle(/in a new tab/).map((button) => button.getAttribute("value")),
    [url, second],
  )
  await click("Remove Example")
  state.tabs = [{ ...initial.tabs[0], title: "Changed" }]
  await page.screen.findByRole("button", { name: "Changed" })
  assert.ok(!page.screen.queryByText(url))
  await click("Clear history")
  await click("Cancel")
  await click("Clear history")
  await click("Clear all history")
  await page.screen.findByText("No browsing history yet.")
  await page.user.click(page.screen.getByRole("searchbox"))
  await page.user.keyboard("{Escape}")
  assert.ok(!page.screen.queryByRole("searchbox"))
})

it("ignores a navigation delivered after the pane was hidden and polls again when visible", async () => {
  page = await pageStandIns({}, context)
  let polls = 0
  let hidden = false
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden })
  page.render(
    <BrowserPane
      run={async () => {
        polls++
        if (polls === 1) return { state: initial }
        if (polls === 2) hidden = true
        const title = hidden ? "Unseen" : "Visible"
        return { state: { ...initial, tabs: [{ id: "1", title, url: `${url}${title}` }] } }
      }}
      send={async () => {}}
    />,
  )
  await waitFor(() => assert.ok(hidden))
  hidden = false
  await page.screen.findByRole("button", { name: "Visible" })
  await click("History")
  assert.ok(page.screen.getByText(`${url}Visible`))
  assert.ok(!page.screen.queryByText(`${url}Unseen`))
})

it("keeps exact favorites after clearing history and closing all tabs, and removes them independently", async () => {
  const { state, commands } = await render()
  await click("Add to favorites")
  await click("Remove from favorites")
  const exact = "https://example.org/watch?v=123#chapter"
  state.tabs = [{ id: "1", title: "Video", url: exact }]
  await page.screen.findByRole("button", { name: "Video" })
  await click("Add to favorites")
  await click("History")
  await click("Clear history")
  await click("Clear all history")
  state.active = ""
  state.tabs = []
  await page.screen.findByText("Browse with Pi")
  await click("Favorites")
  assert.ok(!page.screen.queryByText(url))
  const search = page.screen.getByRole("searchbox", { name: "Search favorites" })
  await page.user.type(search, "other")
  await page.screen.findByText("No matching pages.")
  await page.user.clear(search)
  await page.user.click(page.screen.getByTitle(`Open ${exact} in a new tab`))
  await waitFor(() => assert.deepEqual(commands, [{ action: "new", url: exact }]))
  await click("Favorites")
  await click("Remove Video")
  await page.screen.findByText("Select ☆ beside the address to add a favorite.")
})

it("can stop recording new visits without preventing favorites or deleting earlier visits", async () => {
  const { state } = await render()
  await click("History")
  const recording = () => page.screen.getByRole("checkbox", { name: "Save history on this device" })
  await page.user.click(recording())
  state.tabs = [{ id: "2", title: "Unlisted", url: `${url}unlisted` }]
  state.active = "2"
  await page.screen.findByRole("button", { name: "Unlisted" })
  await click("Add to favorites")
  await click("Favorites")
  assert.ok(page.screen.getByText(`${url}unlisted`))
  await click("History")
  await page.user.click(recording())
  assert.ok(page.screen.getByText(url))
  assert.ok(!page.screen.queryByText(`${url}unlisted`))
  state.tabs = [{ id: "2", title: "Listed", url: `${url}listed` }]
  await page.screen.findByText(`${url}listed`)
})

it("does not record paused browsing on resume, blank pages or credential-bearing URLs", async () => {
  const { state } = await render()
  await click("Pause Pi")
  await page.screen.findByText("Pi is paused")
  state.tabs = [{ id: "1", title: "Private", url: `${url}private` }]
  await page.screen.findByRole("button", { name: "Private" })
  await click("Resume")
  await page.screen.findByText("You and Pi share this browser")
  for (const address of ["about:blank", "data:,hello", "https://user:pass@example.org/"]) {
    state.tabs = [{ id: "1", title: address, url: address }]
    await page.screen.findByRole("button", { name: address })
    assert.ok(
      page.screen.getByRole("button", { name: "Add to favorites" }).hasAttribute("disabled"),
    )
  }
  await click("History")
  assert.equal(page.screen.getAllByTitle(/in a new tab/).length, 1)
  assert.ok(page.screen.getByTitle(`Open ${url} in a new tab`))
})

it("keeps frames and diagnostics tied to their tab when switching", async () => {
  const { state, commands } = await render()
  await click("Developer tools")
  await page.screen.findByText("entry: console")
  state.tabs = [...state.tabs, { id: "2", title: "Other", url: "https://example.com" }]
  await click("Other")
  assert.deepEqual(commands.at(-1), { action: "switch", tab: "2" })
  state.active = "2"
  state.frame = undefined
  await page.screen.findByText("Waiting for page…")
  assert.equal(page.screen.queryByText("entry: console"), null)
  assert.equal(page.screen.queryByAltText("Browser page"), null)
})

it("inserts composed text and Enter into the focused field", async () => {
  const { commands } = await render()
  await click("Insert text")
  const input = (await page.screen.findByLabelText("Text for page")) as HTMLInputElement
  fireEvent.change(input, { target: { value: "你好，Pi" } })
  await click("Insert")
  await waitFor(() => assert.equal(input.value, ""))
  await click("Enter ↵")
  assert.deepEqual(commands, [
    { action: "type", text: "你好，Pi" },
    { action: "key", key: "Enter" },
  ])
})

it("offers a one-click install then opens the first tab", async () => {
  page = await pageStandIns({}, context)
  let installed = false
  page.render(
    <BrowserPane
      run={async (command) => {
        if (command.action === "install") installed = true
        return installed
          ? { state: initial }
          : { installation: "Chromium required", canInstall: true }
      }}
      send={async () => {}}
    />,
  )
  await page.screen.findByText("Chromium required")
  await click("Install Chromium")
  await page.screen.findByAltText("Browser page")
})

it("opens the first URL from the Traditional Chinese start screen", async () => {
  page = await pageStandIns(
    {
      language: "zh-Hant",
      builtIns: ["commands", "things", "transcript", "mentions", "preferences"],
      facets: [{ name: "narumiruna.browser", facet: browserWeb }],
    },
    context,
  )
  const commands: Command[] = []
  page.render(
    <BrowserPane
      run={async (command) => {
        if (command.action !== "state") commands.push(command)
        return { state: { ...initial, active: "", tabs: [], frame: undefined } }
      }}
      send={async () => {}}
    />,
  )
  await waitFor(() => assert.ok(page.screen.getByText("與 Pi 一起瀏覽")), { timeout: 1500 })
  await click("歷史紀錄")
  await page.screen.findByText("還沒有瀏覽紀錄。")
  await click("我的最愛")
  await page.screen.findByText("點選網址旁的 ☆，即可加入我的最愛。")
  await page.user.type(page.screen.getByRole("textbox", { name: "網址" }), "example.org{Enter}")
  await waitFor(() => assert.deepEqual(commands, [{ action: "new", url: "https://example.org" }]))
})
