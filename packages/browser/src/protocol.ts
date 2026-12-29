import { int, lit, num, obj, oneOf, opt, type Static, str, union } from "@earendil-works/pi-roam/v1"

export type Scope = { conversation: string; agent: boolean }
export type Access = Scope & { install: boolean }
export type Point = { x: number; y: number }
export type Viewport = { width: number; height: number }
export type Region = Point & Viewport
export type ElementTarget = { region: Region; label: string }

/** A captured selection. Screenshots use JPEG base64 without a data URL prefix. */
export type Annotation = {
  scroll?: Point
  url: string
  viewport: Viewport
  region: Region
  screenshot: string
  element?: string
  styles?: Record<string, string>
  comment: string
}

const position = { x: num(), y: num() }
const selector = str({ min: 1, max: 16384 })
const panel = oneOf("console", "errors", "network")
export type Panel = Static<typeof panel>

export function browserUrl(value: string) {
  const parsed = URL.parse(value)
  if (
    parsed &&
    ["http:", "https:"].includes(parsed.protocol) &&
    !parsed.username &&
    !parsed.password
  )
    return parsed
}

const url = str({ min: 1, max: 65536 })
const tab = { tab: str({ min: 1, max: 128 }) }
const size = int({ min: 100, max: 4096 })
export const parameters = {
  new: { url: opt(url) },
  navigate: { url },
  switch: tab,
  close: tab,
  back: {},
  forward: {},
  reload: {},
  tabs: {},
  screenshot: {},
  read: {},
  resize: { width: size, height: size },
  click: { selector },
  fill: { selector, text: str({ max: 65536 }) },
  type: { text: str({ max: 65536 }) },
  key: { key: str({ max: 128 }) },
  mouse: {
    event: oneOf("down", "up", "move", "click"),
    ...position,
    button: opt(oneOf("left", "middle", "right")),
  },
  scroll: { dx: num(), dy: num(), x: opt(num()), y: opt(num()) },
  diagnostics: { panel },
  inspect: position,
} as const

export const Command = union([
  obj({
    action: lit("state"),
    since: opt(int()),
    pane: opt(obj(parameters.resize)),
  }),
  obj({ action: oneOf("install", "pause", "resume", "fit") }),
  obj({ action: lit("preview"), ...position }),
  obj({ action: lit("annotate"), ...position, width: opt(num()), height: opt(num()) }),
  obj({ action: oneOf("back", "forward", "reload", "tabs", "screenshot", "read") }),
  obj({ action: lit("new"), ...parameters.new }),
  obj({ action: lit("navigate"), ...parameters.navigate }),
  obj({ action: lit("switch"), ...parameters.switch }),
  obj({ action: lit("close"), ...parameters.close }),
  obj({ action: lit("resize"), ...parameters.resize }),
  obj({ action: lit("click"), ...parameters.click }),
  obj({ action: lit("fill"), ...parameters.fill }),
  obj({ action: lit("type"), ...parameters.type }),
  obj({ action: lit("key"), ...parameters.key }),
  obj({ action: lit("mouse"), ...parameters.mouse }),
  obj({ action: lit("scroll"), ...parameters.scroll }),
  obj({ action: lit("diagnostics"), ...parameters.diagnostics }),
  obj({ action: lit("inspect"), ...parameters.inspect }),
])
export type Command = Static<typeof Command>
export type BrowserState = {
  scroll?: Point
  tabs: { id: string; title: string; url: string }[]
  active: string
  fitPane: boolean
  viewport: Viewport
  /** Who acts now: `agent` while one of its calls runs, `paused` while a person keeps agents out. */
  control: "agent" | "paused" | "idle"
  revision: number
  /** The page as a picture: JPEG while it moves, WebP once it is still. */
  frame?: Uint8Array<ArrayBuffer>
}
export type Reply = {
  state?: BrowserState
  result?: unknown
  target?: ElementTarget
  annotation?: Annotation
  screenshot?: string
  installation?: string
  canInstall?: boolean
}
