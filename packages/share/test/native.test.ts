import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type TestContext, test } from "node:test"
import { promisify } from "node:util"
import { selection, snapshot } from "../src/transcript.ts"

const runner = resolve(import.meta.dirname, "../src/native.ts")
const entry = {
  id: "3",
  parentId: null,
  type: "message",
  timestamp: new Date(1000).toISOString(),
  message: { role: "user", content: "字 </script> $&", timestamp: 1000 },
}

async function sandbox(t: TestContext) {
  const rows = await snapshot(async () => ({
    items: [
      { id: 3, kind: "pi.user", model: [entry.message] },
      {
        id: 4,
        kind: "pi.assistant",
        model: [
          {
            role: "assistant",
            timestamp: 2000,
            content: [
              { type: "thinking", thinking: "omitted thinking" },
              {
                type: "toolCall",
                id: "omitted id",
                name: "bash",
                arguments: { command: "omitted command" },
              },
            ],
          },
        ],
      },
      {
        id: 5,
        kind: "pi.tool-result",
        model: [
          {
            role: "toolResult",
            timestamp: 3000,
            toolName: "bash",
            toolCallId: "omitted id",
            isError: false,
            content: [{ type: "text", text: "output only <ok>" }],
            details: { key: "omitted metadata" },
          },
        ],
      },
    ],
    more: false,
  }))
  const [user, output] = selection(rows, [rows[0].preview, rows[2].preview]) ?? []
  assert.deepEqual(user, entry)
  assert.ok(output?.type === "custom_message" && output.display)
  assert.match(String(output.content), /output only <ok>/)
  assert.doesNotMatch(JSON.stringify(output), /omitted/)
  const dir = await mkdtemp(join(tmpdir(), "roam-native-test-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(join(dir, "entries.json"), JSON.stringify([user, output]))
  // Use neither the developer's CLI credentials nor their PATH. Intercept Radius in the child.
  await writeFile(
    join(dir, "fetch.mjs"),
    `
    import { writeFileSync } from "node:fs"
    globalThis.fetch = async (url, options) => {
      if (options.headers.Authorization !== 'Bearer mock-key') throw new Error('unexpected request')
      writeFileSync('radius.url', String(url))
      writeFileSync('radius.jsonl', options.body)
      return Response.json({artifact: {canonical_url: 'https://radius.example/session/abcd'}})
    }
  `,
  )
  return {
    dir,
    output,
    async run(env: NodeJS.ProcessEnv = {}) {
      const { stdout } = await promisify(execFile)(
        process.execPath,
        ["--import", "./fetch.mjs", runner],
        {
          cwd: dir,
          timeout: 15000,
          env: { PATH: dir, HOME: dir, TMPDIR: dir, PI_CODING_AGENT_DIR: dir, ...env },
        },
      )
      return JSON.parse(stdout)
    },
  }
}

test("native /share falls back to gh, uses the default viewer and exports a Pi session", async (t) => {
  const { dir, run, output } = await sandbox(t)
  await writeFile(
    join(dir, "gh"),
    `#!/bin/sh
[ "$*" = 'auth status' ] && exit 0
[ "$1 $2 $3" = 'gist create --public=false' ] || exit 1
case "$4" in */session.html) ;; *) exit 1 ;; esac
/bin/cp "$4" captured.html || exit 1
echo gist >> uploads
echo https://gist.github.com/example/abcd1234
`,
    { mode: 0o700 },
  )
  assert.deepEqual(await run(), {
    url: "https://pi.dev/session/#abcd1234",
    gist: "https://gist.github.com/example/abcd1234",
  })
  const html = await readFile(join(dir, "captured.html"), "utf8")
  const data = /<script id="session-data" type="application\/json">([^<]+)</.exec(html)?.[1]
  assert.ok(data)
  const session = JSON.parse(Buffer.from(data, "base64").toString())
  assert.deepEqual(session.entries, [entry, output])
  assert.equal(session.header.cwd, "/")
  assert.equal(session.leafId, output.id)
  assert.equal(session.systemPrompt, "")
  assert.deepEqual(session.tools, [])
  assert.deepEqual(await run({ PI_SHARE_VIEWER_URL: "javascript:alert(1)" }), { failure: "failed" })
  await writeFile(join(dir, "settings.json"), JSON.stringify({ sessionShareDestination: "radius" }))
  assert.deepEqual(await run(), { failure: "failed" })
  assert.equal(await readFile(join(dir, "uploads"), "utf8"), "gist\n")
})

test("native Radius uses organization visibility and its canonical URL, not PI_SHARE_VIEWER_URL", async (t) => {
  const { dir, run, output } = await sandbox(t)
  assert.deepEqual(
    await run({ RADIUS_API_KEY: "mock-key", PI_SHARE_VIEWER_URL: "https://viewer.example/" }),
    {
      url: "https://radius.example/session/abcd",
    },
  )
  const url = new URL(await readFile(join(dir, "radius.url"), "utf8"))
  assert.equal(url.searchParams.get("visibility"), "organization")
  const [header, message, result, metadata] = (await readFile(join(dir, "radius.jsonl"), "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
  assert.equal(header.cwd, "/")
  assert.deepEqual(message, entry)
  assert.deepEqual(result, output)
  assert.equal(metadata.customType, "pi.share")
  assert.equal(metadata.parentId, output.id)
  assert.deepEqual(metadata.data, { systemPrompt: "", tools: [] })
})
