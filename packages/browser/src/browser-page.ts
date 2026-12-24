import type { Page, Request } from "playwright"
import type { Command, Panel, Point, Region, Reply } from "./protocol.ts"

// Keep URL tokens out of request summaries and annotation metadata.
function summaryUrl(value: string) {
  const url = URL.parse(value)
  return url && ["https:", "http:"].includes(url.protocol)
    ? url.origin + url.pathname
    : (url?.protocol ?? "")
}

// Track requests from their start, not just their response: a request made during
// a pause can complete after the agent has been allowed back in.
export function diagnostics(page: Page, paused: () => boolean) {
  const panels: Record<Panel, string[]> = { console: [], errors: [], network: [] }
  const privatePanels: Record<Panel, string[]> = { console: [], errors: [], network: [] }
  const requests = new WeakMap<Request, boolean>()
  function record(panel: Panel, value: string) {
    const entries = (paused() ? privatePanels : panels)[panel]
    entries.push(value.slice(0, 2048))
    if (entries.length > 100) entries.shift()
  }
  function network(request: Request, status: string) {
    if (requests.get(request) === paused())
      record(
        "network",
        `${request.method()} ${status} ${request.resourceType()} ${summaryUrl(request.url())}`,
      )
  }
  page.on("request", (request) => {
    requests.set(request, paused())
  })
  page.on("response", (response) => network(response.request(), String(response.status())))
  page.on("requestfailed", (request) => network(request, request.failure()?.errorText ?? "failed"))
  page.on("console", (message) => {
    record("console", `${message.type()}: ${message.text()}`)
    if (message.type() === "error") record("errors", message.text())
  })
  page.on("pageerror", (error) => record("errors", error.stack ?? error.message))
  return {
    read(panel: Panel) {
      return paused()
        ? panels[panel].concat(privatePanels[panel]).slice(-100)
        : panels[panel].slice()
    },
    clearPrivate() {
      for (const entries of Object.values(privatePanels)) entries.length = 0
    },
  }
}

function capture(page: Page, signal?: AbortSignal, clip?: Region) {
  return page
    .screenshot({ type: "jpeg", quality: 85, signal, clip })
    .then((image) => image.toString("base64"))
}

// Runs in the page. Return selected metadata rather than copying inputs or an entire DOM subtree.
function describeElement({ x, y, preview }: Point & { preview: boolean }) {
  const element = document.elementFromPoint(x, y)
  if (!element) return
  const { x: left, y: top, width, height } = element.getBoundingClientRect()
  const region = { x: left, y: top, width, height }
  const id = element.id ? `#${element.id.slice(0, 40)}` : ""
  const classes = Array.from(element.classList)
    .slice(0, 2)
    .map((name) => `.${name.slice(0, 30)}`)
  const target = { region, label: element.localName.slice(0, 64) + id + classes.join("") }
  if (preview) return { target }

  const path: string[] = []
  let node: Element | null = element
  while (node) {
    if (node.id) {
      path.unshift(`#${CSS.escape(node.id)}`)
      break
    }
    const parent: Element | null = node.parentElement
    const index = parent ? Array.from(parent.children).indexOf(node) + 1 : 0
    path.unshift(node.localName + (index ? `:nth-child(${index})` : ""))
    node = parent
  }
  const style = getComputedStyle(element)
  const styles = Object.fromEntries(
    [
      "display",
      "position",
      "color",
      "background-color",
      "font-family",
      "font-size",
      "font-weight",
      "line-height",
      "padding",
      "margin",
      "gap",
      "border",
      "border-radius",
      "width",
      "height",
    ].map((key) => [key, style.getPropertyValue(key)]),
  )
  const details = {
    selector: path.join(" > "),
    tag: element.localName,
    classes: element.getAttribute("class"),
    role: element.getAttribute("role"),
    label: element.getAttribute("aria-label"),
  }
  return {
    target,
    details: {
      element: JSON.stringify(details),
      styles,
      scroll: { x: window.scrollX, y: window.scrollY },
    },
  }
}

function draggedRegion({ x, y, width, height }: Point & Partial<Region>) {
  return width && height ? { x, y, width, height } : undefined
}

export async function pageAction(
  page: Page,
  command: Command,
  signal?: AbortSignal,
): Promise<Reply> {
  const navigation = { waitUntil: "domcontentloaded", signal } as const
  switch (command.action) {
    case "new":
    case "navigate": {
      if (!command.url) break
      await page.goto(command.url, navigation)
      break
    }
    case "back":
      await page.goBack(navigation)
      break
    case "forward":
      await page.goForward(navigation)
      break
    case "reload":
      await page.reload(navigation)
      break
    case "click":
      await page.locator(command.selector).click({ signal })
      break
    case "fill":
      await page.locator(command.selector).fill(command.text, { signal })
      break
    case "type":
      if ([...command.text].length === 1) await page.keyboard.type(command.text)
      else await page.keyboard.insertText(command.text)
      break
    case "key":
      await page.keyboard.press(command.key)
      break
    case "mouse": {
      const { x, y, event, button } = command
      if (event === "click") await page.mouse.click(x, y, { button })
      else {
        await page.mouse.move(x, y)
        signal?.throwIfAborted()
        if (event === "down") await page.mouse.down({ button })
        if (event === "up") await page.mouse.up({ button })
      }
      break
    }
    case "scroll":
      if (command.x !== undefined && command.y !== undefined)
        await page.mouse.move(command.x, command.y)
      signal?.throwIfAborted()
      await page.mouse.wheel(command.dx, command.dy)
      break
    case "screenshot":
      return { screenshot: await capture(page, signal) }
    case "read":
      return { result: (await page.ariaSnapshot({ signal })).slice(0, 65536) }
    case "preview":
    case "inspect":
    case "annotate": {
      const area = command.action === "annotate" ? draggedRegion(command) : undefined
      const { target, details } =
        (await page.evaluate(describeElement, {
          x: command.x + (area?.width ?? 0) / 2,
          y: command.y + (area?.height ?? 0) / 2,
          preview: command.action === "preview",
        })) ?? {}
      if (command.action === "preview") return { target }
      if (command.action === "inspect")
        return {
          result:
            target && details
              ? `${details.element}\n${JSON.stringify({ region: target.region, styles: details.styles }, null, 2)}`
              : "No element at this point",
        }
      const region = area ?? target?.region
      if (!region) throw new Error("No element at this point")
      const viewport = page.viewportSize()
      if (!viewport) throw new Error("The tab has no viewport.")
      return {
        target: area ? undefined : target,
        annotation: {
          ...details,
          region,
          viewport,
          url: summaryUrl(page.url()),
          comment: "",
          screenshot: await capture(page, signal, region),
        },
      }
    }
    default:
      throw new Error(`Unknown page action: ${command.action}`)
  }
  return { result: page.url() }
}
