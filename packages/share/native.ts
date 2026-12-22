// Run outside Roam's facet bundle: Pi loads assets relative to its distribution and owns global TUI state.
import { readFileSync, statSync } from "node:fs"
import { stripVTControlCharacters } from "node:util"
import {
  initTheme,
  ModelRuntime,
  SessionManager,
  type SessionMessageEntry,
  SettingsManager,
} from "@earendil-works/pi-coding-agent"
import type { Publication } from "./own.ts"

// The pinned CLI ships /share but doesn't expose it in its public SDK.
const sdk = import.meta.resolve("@earendil-works/pi-coding-agent")
const { shareSession } = await import(new URL("./modes/interactive/session-share.js", sdk).href)
const { exportSessionToHtml } = await import(new URL("./core/export-html/index.js", sdk).href)
const { exportSessionToJsonl } = await import(new URL("./core/session-export.js", sdk).href)

function webUrl(value: string): string {
  const { protocol } = new URL(value)
  if ((protocol !== "http:" && protocol !== "https:") || /\s/.test(value)) {
    throw new Error("Not a web URL")
  }
  return value
}

function publication(status: string): Publication {
  const match = /^Share URL: (\S+)(?:\nGist: (\S+))?$/.exec(stripVTControlCharacters(status))
  if (!match) throw new Error("Unexpected Pi share status")
  return { url: webUrl(match[1]), ...(match[2] && { gist: webUrl(match[2]) }) }
}

const entries: SessionMessageEntry[] = JSON.parse(readFileSync("entries.json", "utf8"))
// No server or project path in the header, and no Roam instructions or tool definitions in pi.share.
const sessionManager = SessionManager.inMemory("/", undefined, entries)
const state = { systemPrompt: "", tools: [] }
const settingsManager = SettingsManager.create(process.cwd())
initTheme(settingsManager.getTheme())
const modelRuntime =
  settingsManager.getSessionShareDestination() === "gist"
    ? undefined
    : await ModelRuntime.create({ refreshOnCreate: false })
let result: Publication | undefined
let failure = "failed"
try {
  await shareSession({
    session: {
      settingsManager,
      sessionManager,
      modelRuntime,
      state,
      async exportToHtml(outputPath: string, options: { themeName: string }) {
        if (process.env.PI_SHARE_VIEWER_URL) webUrl(process.env.PI_SHARE_VIEWER_URL)
        // Pi's HTML exporter requires a file-backed session, unlike its Radius exporter.
        const file = exportSessionToJsonl(sessionManager, "session.jsonl")
        await exportSessionToHtml(SessionManager.open(file), state, { ...options, outputPath })
        if (statSync(outputPath).size > 2 * 1024 * 1024) {
          failure = "tooLarge"
          throw new Error(failure)
        }
        return outputPath
      },
    },
    ui: { setFocus() {}, requestRender() {} },
    editorContainer: { clear() {}, addChild() {} },
    editor: {},
    showStatus(status: string) {
      result = publication(status)
    },
    showError() {}, // Never send gh stderr, paths or provider responses to the page.
  })
  process.stdout.write(JSON.stringify(result ?? { failure }))
} finally {
  await modelRuntime?.dispose()
}
