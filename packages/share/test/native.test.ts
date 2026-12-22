import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type TestContext, test } from "node:test"
import { promisify } from "node:util"

const runner = resolve(import.meta.dirname, "../native.ts")
const entry = {
  id: "3",
  parentId: null,
  type: "message",
  timestamp: new Date(1000).toISOString(),
  message: { role: "user", content: "字 </script> $&", timestamp: 1000 },
}

async function sandbox(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "roam-native-test-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(join(dir, "entries.json"), JSON.stringify([entry]))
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
  const { dir, run } = await sandbox(t)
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
  assert.deepEqual(session.entries, [entry])
  assert.equal(session.header.cwd, "/")
  assert.equal(session.leafId, entry.id)
  assert.equal(session.systemPrompt, "")
  assert.deepEqual(session.tools, [])
  assert.deepEqual(await run({ PI_SHARE_VIEWER_URL: "javascript:alert(1)" }), { failure: "failed" })
  await writeFile(join(dir, "settings.json"), JSON.stringify({ sessionShareDestination: "radius" }))
  assert.deepEqual(await run(), { failure: "failed" })
  assert.equal(await readFile(join(dir, "uploads"), "utf8"), "gist\n")
})

test("native Radius uses organization visibility and its canonical URL, not PI_SHARE_VIEWER_URL", async (t) => {
  const { dir, run } = await sandbox(t)
  assert.deepEqual(
    await run({ RADIUS_API_KEY: "mock-key", PI_SHARE_VIEWER_URL: "https://viewer.example/" }),
    {
      url: "https://radius.example/session/abcd",
    },
  )
  const url = new URL(await readFile(join(dir, "radius.url"), "utf8"))
  assert.equal(url.searchParams.get("visibility"), "organization")
  const [header, message, metadata] = (await readFile(join(dir, "radius.jsonl"), "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
  assert.equal(header.cwd, "/")
  assert.deepEqual(message, entry)
  assert.equal(metadata.customType, "pi.share")
  assert.equal(metadata.parentId, entry.id)
  assert.deepEqual(metadata.data, { systemPrompt: "", tools: [] })
})
