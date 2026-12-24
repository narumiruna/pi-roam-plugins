import type { BrowserContext, chromium, Page } from "playwright"
import { pageAction } from "./browser-page.ts"
import type { BrowserState, Command, Reply, Scope } from "./protocol.ts"
import { Tab, viewport } from "./tab.ts"

// No persistent profile. A conversation owns its process, including cookies, popups and site storage.
class Conversation {
  readonly tabs: Tab[] = []
  active?: Tab
  context?: Promise<BrowserContext>
  timer?: NodeJS.Timeout
  access = new AbortController()
  agents = 0

  track(page: Page, onEmpty: () => void) {
    const tab = new Tab(page, () => this.access.signal.aborted)
    this.tabs.push(tab)
    this.active = tab
    page.once("close", () => {
      tab.stop()
      this.tabs.splice(this.tabs.indexOf(tab), 1)
      if (this.active === tab) this.active = this.tabs.at(-1)
      if (!this.tabs.length) onEmpty()
    })
  }

  async close() {
    clearTimeout(this.timer)
    const context = await this.context?.catch(() => undefined)
    await context?.browser()?.close()
  }

  snapshot(frame?: BrowserState["frame"]): BrowserState {
    const active = this.active
    return {
      tabs: this.tabs.map(({ id, title, page }) => ({ id, title, url: page.url() })),
      active: active?.id ?? "",
      fitPane: active?.fitPane ?? true,
      viewport: active?.page.viewportSize() ?? viewport,
      control: this.access.signal.aborted ? "paused" : this.agents ? "agent" : "idle",
      revision: active?.revision ?? 0,
      scroll: active?.scroll,
      frame,
    }
  }

  async watch(command: Extract<Command, { action: "state" }>): Promise<Reply> {
    const tab = this.active
    if (tab?.fitPane && command.pane) await tab.resize(command.pane)
    for (const other of this.tabs) other.refreshTitle()
    const frame = await tab?.next(command.since)
    return { state: this.snapshot(tab === this.active ? frame : undefined) }
  }
}

export class BrowserEngine {
  private readonly conversations = new Map<string, Conversation>()
  private readonly chromium: typeof chromium
  private readonly idleMs: number

  constructor(browser: typeof chromium, idleMs = 30 * 60 * 1000) {
    this.chromium = browser
    this.idleMs = idleMs
  }

  private async launch(key: string, room: Conversation) {
    const browser = await this.chromium.launch({ channel: "chromium", chromiumSandbox: true })
    try {
      const context = await browser.newContext({ viewport, acceptDownloads: false })
      context.setDefaultTimeout(10_000)
      context.setDefaultNavigationTimeout(30_000)
      context.on("page", (page) => room.track(page, () => void this.discard(key, room)))
      return context
    } catch (error) {
      await browser.close()
      throw error
    }
  }

  // Remove the old room before awaiting shutdown. A concurrent navigation must get a fresh context.
  private discard(key: string, room: Conversation) {
    if (this.conversations.get(key) !== room) return
    this.conversations.delete(key)
    if (room.access.signal.aborted) {
      const paused = new Conversation()
      paused.access = room.access
      this.conversations.set(key, paused)
    }
    return room.close()
  }

  async close() {
    const rooms = [...this.conversations.values()]
    this.conversations.clear()
    await Promise.all(rooms.map((room) => room.close()))
  }

  async run(
    { conversation: key, agent }: Scope,
    command: Command,
    expectedTab?: string,
  ): Promise<Reply> {
    const room = this.conversations.get(key) ?? new Conversation()
    if (
      agent &&
      ["state", "install", "pause", "resume", "fit", "preview", "annotate"].includes(command.action)
    ) {
      throw new Error("This action is reserved for people.")
    }
    if (command.action === "pause") {
      this.conversations.set(key, room)
      room.access.abort(new Error("Pi is paused. Wait for a person to resume this browser."))
      return {}
    }
    if (command.action === "resume") {
      if (room.access.signal.aborted) {
        for (const tab of room.tabs) tab.logs.clearPrivate()
        room.access = new AbortController()
        if (!room.context) this.conversations.delete(key)
      }
      return {}
    }
    if (command.action === "state") return room.watch(command)

    const signal = agent ? room.access.signal : undefined
    signal?.throwIfAborted()
    // Input was collected against a particular image. Never redirect it to a popup or Pi's new tab.
    if (expectedTab !== undefined && expectedTab !== (room.active?.id ?? "")) {
      throw new Error("The active tab changed. Check the page and try again.")
    }
    if ((command.action === "new" || command.action === "navigate") && command.url !== undefined) {
      const url = URL.parse(command.url)
      if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password) {
        throw new Error("Enter an HTTP or HTTPS URL without embedded credentials.")
      }
    }
    if (agent) room.agents++
    try {
      if (command.action === "new" || (command.action === "navigate" && !room.active)) {
        this.conversations.set(key, room)
        room.context ??= this.launch(key, room).catch((error) => {
          void this.discard(key, room)
          throw error
        })
        const context = await room.context
        signal?.throwIfAborted()
        const page = await context.newPage()
        signal?.throwIfAborted()
        return await pageAction(page, command, signal)
      }
      if (command.action === "tabs" || command.action === "switch" || command.action === "close") {
        if (command.action === "switch" || command.action === "close") {
          const target = room.tabs.find((tab) => tab.id === command.tab)
          if (!target) throw new Error("Tab not found in this conversation.")
          if (command.action === "close") await target.page.close()
          else room.active = target
        }
        await Promise.all(
          room.tabs.map(async (tab) => {
            tab.title = await tab.page.title().catch(() => "")
          }),
        )
        return { result: room.snapshot() }
      }
      const tab = room.active
      if (!tab) throw new Error("Open a URL or a new tab first.")
      switch (command.action) {
        case "diagnostics":
          return { result: tab.logs.read(command.panel) }
        case "fit":
          tab.fitPane = true
          return {}
        case "resize":
          tab.fitPane = false
          await tab.resize(command)
          return { result: tab.page.viewportSize() }
        default:
          return await pageAction(tab.page, command, signal)
      }
    } finally {
      if (agent) room.agents--
      if (room.context && this.conversations.get(key) === room) {
        clearTimeout(room.timer)
        room.timer = setTimeout(() => void this.discard(key, room), this.idleMs).unref()
      }
      // A pause withholds even errors and results from calls that could not be interrupted.
      signal?.throwIfAborted()
    }
  }
}
