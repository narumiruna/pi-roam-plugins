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
import { useState } from "react"
import web from "../web.tsx"

function Preview({ file }: { file: ViewedFile }) {
  const viewers = useRegistry(FileViewers)
  const [status, report] = useState<ViewerStatus>({ kind: "loading" })
  if (!viewers) return null
  const find = (ext: string) =>
    [...viewers.values()].find(({ value }) => value.extensions.includes(ext))?.value
  assert.equal(find("glb")?.holds, "bytes")
  assert.equal(find("stl")?.holds, "bytes")
  assert.equal(find("obj")?.holds, "text")
  const viewer = find("gltf")
  assert.equal(viewer?.holds, "text")
  return (
    <>
      <viewer.component file={file} onStatus={report} />
      {status.kind === "failed" && <p role="alert">{status.text}</p>}
    </>
  )
}

const file: ViewedFile = {
  name: "hull.gltf",
  path: "/tank/hull.gltf",
  size: 50,
  url: () => assert.fail("Unexpected download"),
  page: () => assert.fail("Unexpected page request"),
  text: () => assert.fail("Unexpected text request"),
}

const open = () =>
  pageStandIns(
    {
      builtIns: ["files"],
      facets: [{ name: "narumiruna.model-viewer", facet: web }],
    },
    BACKGROUND_CONTEXT,
  )

test("the file viewer asks once for a single-use URL and reports unsupported resources", async (t) => {
  const page = await open()
  t.after(() => page.close(BACKGROUND_CONTEXT))
  const url = t.mock.fn(async () => "https://example.org/signed")
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ asset: { version: "2.0" }, buffers: [{ uri: "hull.bin" }] }),
  )
  page.render(<Preview file={{ ...file, url }} />)
  assert.match((await page.screen.findByRole("alert")).textContent ?? "", /references other files/)
  assert.equal(url.mock.callCount(), 1)
  assert.equal(url.mock.calls[0].arguments.at(0), "once")
  assert.equal(fetch.mock.callCount(), 1)
})

test("oversized models are not downloaded", async (t) => {
  const page = await open()
  t.after(() => page.close(BACKGROUND_CONTEXT))
  page.render(<Preview file={{ ...file, size: 64 * 1024 * 1024 + 1 }} />)
  assert.match((await page.screen.findByRole("alert")).textContent ?? "", /64 MiB/)
})
