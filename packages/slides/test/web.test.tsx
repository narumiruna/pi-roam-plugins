import assert from "node:assert/strict"
import { test } from "node:test"
import { BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1"
import { pageStandIns } from "@earendil-works/pi-roam/v1/testing/page"
import { useRegistry } from "@earendil-works/pi-roam/v1/web"
import {
  FileViewers,
  type ViewedFile,
  type ViewerStatus,
} from "@earendil-works/pi-roam/v1/web/files"
import { SessionParts } from "@earendil-works/pi-roam/v1/web/transcript"
import { waitFor } from "@testing-library/dom"
import { useState } from "react"
import { FRAME } from "../src/own.ts"
import web from "../web.tsx"

const file: ViewedFile = {
  name: "talk.slidev",
  path: "/talk.slidev",
  size: 500,
  url: () => assert.fail("Unexpected download"),
  text: () => assert.fail("Unexpected text request"),
  page: () => assert.fail("Unexpected page request"),
}

function Preview({ file }: { file: ViewedFile }) {
  const viewers = useRegistry(FileViewers)
  const parts = useRegistry(SessionParts)
  const [status, report] = useState<ViewerStatus>({ kind: "loading" })
  if (!viewers || !parts) return null
  const viewer = viewers.get("narumiruna.slides.deck")?.value
  assert.ok(viewer)
  assert.deepEqual(viewer.extensions, ["slidev"])
  const pane = parts.find((part) => part.part === "narumiruna.slides.pane")
  assert.ok(pane?.slot === "side")
  assert.equal(pane.opens, "menu")
  assert.equal(pane.placement, "beside")
  return (
    <>
      <viewer.component file={file} onStatus={report} />
      {status.kind === "failed" ? <p role="alert">{status.text}</p> : <span>{status.kind}</span>}
    </>
  )
}

const open = () =>
  pageStandIns(
    {
      builtIns: ["files", "transcript"],
      facets: [{ name: "narumiruna.slides", facet: web }],
    },
    BACKGROUND_CONTEXT,
  )

test("oversized decks are not downloaded", async (t) => {
  const page = await open()
  t.after(() => page.close(BACKGROUND_CONTEXT))
  page.render(<Preview file={{ ...file, size: 64 * 1024 * 1024 + 1 }} />)
  assert.match((await page.screen.findByRole("alert")).textContent ?? "", /64 MiB/)
})

test("only the selected frame gets the export, not the signed URL; notes stay plain text", async (t) => {
  const page = await open()
  t.after(() => page.close(BACKGROUND_CONTEXT))
  const html = '<script type="module">/* 簡報 */</script><div data-slidev-export-hide></div>'
  const url = t.mock.fn(async () => "https://example.test/signed")
  t.mock.method(globalThis, "fetch", async () => new Response(html))
  page.render(<Preview file={{ ...file, url }} />)
  await waitFor(() => assert.equal(document.querySelector("iframe")?.getAttribute("src"), FRAME))
  const frame = document.querySelector("iframe")
  assert.ok(frame instanceof window.HTMLIFrameElement)
  assert.equal(frame.getAttribute("sandbox"), "allow-scripts")
  assert.equal(url.mock.callCount(), 1)
  assert.equal(url.mock.calls[0].arguments.at(0), "once")
  const { port1, port2 } = new MessageChannel()
  t.after(() => {
    port1.close()
    port2.close()
  })
  const sent: unknown[] = []
  port1.onmessage = ({ data }) => sent.push(data)
  const connect = (source: Window | null, origin: string) =>
    window.dispatchEvent(
      new window.MessageEvent("message", { data: FRAME, source, origin, ports: [port2] }),
    )
  connect(window, "null")
  connect(frame.contentWindow, "https://example.test")
  assert.equal(port2.onmessage, null)
  connect(frame.contentWindow, "null")
  await waitFor(() => assert.deepEqual(sent, [html]))
  port1.postMessage("shown")
  await page.screen.findByText("shown")
  port1.postMessage({ page: 16, total: 64, notes: "<b>講稿</b>" })
  await page.screen.findByText("16 / 64")
  await page.screen.findByText("<b>講稿</b>")
  await page.user.click(page.screen.getByRole("button", { name: /Next step/ }))
  await waitFor(() => assert.deepEqual(sent, [html, "ArrowRight"]))
})
