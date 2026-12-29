import { randomUUID } from "node:crypto"
import type { CDPSession, Page } from "playwright"
import { diagnostics } from "./browser-page.ts"
import type { Point, Viewport } from "./protocol.ts"

// Before a pane connects, agent-only tabs still need a deterministic viewport.
export const viewport = { width: 1280, height: 800 }
const titleIntervalMs = 500
// A moving page streams as small, slightly soft JPEGs. Chromium's stream has no better format, but its screenshots do: a
// page without a new frame for `stillMs` is sent once more, sharp. That one takes longer to encode, so a single change
// (a click's effect, a blinking caret) waits for it up to `sharpWaitMs` rather than turning soft and sharp again.
const movingQuality = 60
const sharpQuality = 90
const stillMs = 200
const sharpWaitMs = 120
let revision = 0

export class Tab {
  readonly id = randomUUID()
  readonly page: Page
  readonly logs: ReturnType<typeof diagnostics>
  private session?: Promise<CDPSession>
  private timer?: NodeJS.Timeout
  private frame?: Uint8Array<ArrayBuffer>
  revision = 0
  fitPane = true
  scroll?: Point
  title = ""
  private titleAt = -Infinity
  private readonly waiting = new Set<() => void>()
  /** The stream's newest picture, as it came, and when: the same one again is no change. */
  private streamed = ""
  private streamedAt = 0
  private still?: NodeJS.Timeout
  private late?: NodeJS.Timeout
  private sharpening = false

  constructor(page: Page, paused: () => boolean) {
    this.page = page
    this.logs = diagnostics(page, paused)
    // Never pair a new address with the previous page's title in history or favorites.
    page.on("framenavigated", (frame) => {
      if (frame !== page.mainFrame()) return
      this.title = ""
      this.titleAt = -Infinity
    })
  }

  async resize({ width, height }: Viewport) {
    if (![width, height].every((size) => Number.isInteger(size) && size >= 100 && size <= 4096))
      throw new Error("Viewport dimensions must be integers between 100 and 4096")
    const current = this.page.viewportSize()
    if (current?.width === width && current.height === height) return
    await this.page.setViewportSize({ width, height })
    const session = await this.session
    await session?.send("Emulation.setVisibleSize", { width, height })
  }

  // A busy page answers late, so a pane's stream shows the last title known and never waits for it.
  refreshTitle() {
    if (performance.now() - this.titleAt < titleIntervalMs) return
    void this.readTitle()
  }

  async readTitle() {
    const url = this.page.url()
    this.titleAt = performance.now()
    const title = await this.page.title().catch(() => "")
    if (this.page.url() === url) this.title = title
  }

  // A single long poll per pane. Each pane reports the last revision it actually displayed.
  async next(since?: number) {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.stop(), 3000).unref()
    this.session ??= this.start().catch((error) => {
      this.stop()
      throw error
    })
    await this.session
    if (!this.frame || this.revision === since) {
      await new Promise<void>((resolve) => {
        const finish = () => {
          clearTimeout(timeout)
          this.waiting.delete(finish)
          resolve()
        }
        const timeout = setTimeout(finish, 250)
        this.waiting.add(finish)
      })
    }
    return this.revision !== since ? this.frame : undefined
  }

  private async start() {
    const session = await this.page.context().newCDPSession(this.page)
    // Chromium can clamp the backing window to 500 px while the page itself
    // reports 390 px. Match the screencast surface to the input coordinate space.
    try {
      await session.send("Emulation.setVisibleSize", this.page.viewportSize() ?? viewport)
      session.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
        void session.send("Page.screencastFrameAck", { sessionId }).catch(() => {})
        const size = this.page.viewportSize()
        // The native window can finish resizing after setVisibleSize and restore
        // Chromium's minimum width. Correct the surface before showing that frame.
        if (
          size &&
          (metadata.deviceWidth !== size.width || metadata.deviceHeight !== size.height)
        ) {
          void session.send("Emulation.setVisibleSize", size).catch(() => {})
          return
        }
        this.scroll = { x: metadata.scrollOffsetX, y: metadata.scrollOffsetY }
        if (data === this.streamed) return // taking the sharp picture makes the stream repeat itself
        const moving = performance.now() - this.streamedAt < stillMs
        this.streamed = data
        this.streamedAt = performance.now()
        clearTimeout(this.still)
        clearTimeout(this.late)
        const soft = () => this.publish(Buffer.from(data, "base64"))
        if (moving) {
          soft()
          this.still = setTimeout(() => void this.sharpen(session), stillMs)
        } else {
          this.late = setTimeout(soft, sharpWaitMs)
          void this.sharpen(session)
        }
      })
      await session.send("Page.startScreencast", { format: "jpeg", quality: movingQuality })
      return session
    } catch (error) {
      await session.detach().catch(() => {})
      throw error
    }
  }

  private publish(frame: Uint8Array<ArrayBuffer>) {
    this.frame = frame
    this.revision = ++revision
    for (const finish of this.waiting) finish()
  }

  /** Sends the page as it is now in full quality, unless it changes meanwhile. */
  private async sharpen(session: CDPSession) {
    if (this.sharpening) {
      this.still = setTimeout(() => void this.sharpen(session), stillMs)
      return
    }
    this.sharpening = true
    const { streamed } = this
    try {
      const { data } = await session.send("Page.captureScreenshot", {
        format: "webp",
        quality: sharpQuality,
      })
      if (this.streamed !== streamed || !this.session) return
      clearTimeout(this.late)
      this.publish(Buffer.from(data, "base64"))
    } catch {
      // The page closed or navigated: the stream's own picture stands.
    } finally {
      this.sharpening = false
    }
  }

  stop() {
    clearTimeout(this.timer)
    for (const finish of this.waiting) finish()
    clearTimeout(this.still)
    clearTimeout(this.late)
    this.streamed = ""
    this.streamedAt = 0
    void this.session?.then((session) => session.detach()).catch(() => {})
    this.session = undefined
    this.frame = undefined
    this.scroll = undefined
    this.revision = 0
  }
}
