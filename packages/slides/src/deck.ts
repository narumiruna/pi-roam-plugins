import type { Context } from "@earendil-works/pi-roam/v1"
import type { ViewedFile } from "@earendil-works/pi-roam/v1/web/files"

export type DeckFile = Pick<ViewedFile, "name" | "size" | "url">
export type Deck = { html: string } | { error: "invalid" | "large" | "unavailable" }
const MAX_BYTES = 64 * 1024 * 1024

export async function readDeck(file: DeckFile, ctx: Context, signal: AbortSignal): Promise<Deck> {
  if (file.size > MAX_BYTES) return { error: "large" }
  if (!/\.(?:html?|slidev)$/i.test(file.name)) return { error: "invalid" }
  const url = await file.url("once", ctx)
  const response = await fetch(url, { signal })
  if (!response.ok || !response.body) return { error: "unavailable" }

  // The file may have grown since Files inspected it.
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let size = 0
  let html = ""
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > MAX_BYTES) {
      await reader.cancel()
      return { error: "large" }
    }
    html += decoder.decode(value, { stream: true })
  }
  html += decoder.decode()
  // A useful error for a multi-file build or ordinary page, not a security check.
  if (!html.includes("data-slidev-export-hide") || !html.includes('<script type="module">')) {
    return { error: "invalid" }
  }
  return { html }
}
