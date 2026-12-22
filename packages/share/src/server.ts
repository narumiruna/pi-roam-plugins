import { execFile } from "node:child_process"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"
import { pluginFile } from "@earendil-works/chord/plugins"
import {
  type Ctx,
  defineFacet,
  forbidden,
  invalid,
  isChordError,
  withTicks,
} from "@earendil-works/pi-roam/v1"
import { admitOwner } from "@earendil-works/pi-roam/v1/server"
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions"
import { messages } from "./messages.ts"
import { type Publication, Share } from "./own.ts"
import { selection, snapshot } from "./transcript.ts"

function problem(key: "failed" | "tooLarge" | "changed") {
  return invalid("args", `narumiruna.share: ${key}`, { message: messages.message(key) })
}

async function publish(input: string, signal?: AbortSignal): Promise<Publication> {
  if (Buffer.byteLength(input) > 2 * 1024 * 1024) throw problem("tooLarge")
  // Keep Pi's own temporary exports inside the same private directory, including on timeout.
  const dir = await mkdtemp(join(tmpdir(), "roam-share-"))
  try {
    await writeFile(join(dir, "entries.json"), input, { mode: 0o600 })
    const { stdout } = await promisify(execFile)(process.execPath, [pluginFile("src/native.ts")], {
      cwd: dir,
      env: { ...process.env, TMPDIR: dir, TMP: dir, TEMP: dir, GH_PROMPT_DISABLED: "1" },
      timeout: 60_000,
      signal,
    })
    const result: Publication | { failure: "failed" | "tooLarge" } = JSON.parse(stdout)
    if ("failure" in result) throw problem(result.failure)
    return result
  } catch (error) {
    // execFile errors can include stderr from Pi or a credential helper.
    if (isChordError(error)) throw error
    throw problem("failed")
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export default defineFacet((host) => {
  host.serve(
    Share,
    ({ session, conversation }) => {
      const read = async (ctx: Ctx) => {
        const feed = withTicks(await ctx.get(AgentConversation, { session, conversation }), "read")
        if (!feed) throw forbidden("narumiruna.share: transcript not readable")
        return snapshot((query) => feed.entries(query, ctx))
      }
      return {
        preview: async (ctx) => (await read(ctx)).map((row) => row.preview),
        publish: async (selected, ctx) => {
          const entries = selection(await read(ctx), selected)
          if (!entries) throw problem("changed")
          return publish(JSON.stringify(entries), ctx.abortSignal)
        },
      }
    },
    { admit: admitOwner, untraced: true },
  )
})
