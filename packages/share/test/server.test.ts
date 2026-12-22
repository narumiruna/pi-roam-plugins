import assert from "node:assert/strict"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { test } from "node:test"
import {
  BACKGROUND_CONTEXT as context,
  isChordError,
  sessionOf,
  until,
  uuidv7,
  withTicks,
} from "@earendil-works/pi-roam/v1"
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server"
import { AgentConversation, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions"
import {
  ids,
  owner,
  person,
  ROOT_CONVERSATION,
  TEST_MODEL_PROVIDER,
  testModelProvider,
  testServer,
  within,
} from "@earendil-works/pi-roam/v1/testing"
import type { ConversationView } from "@earendil-works/pi-roam/v1/web"
import { Share } from "../src/own.ts"

test("only an owner can share; the server publishes the reviewed conversation with Pi’s viewer URL", {
  timeout: 60000,
}, async (t) => {
  const server = await testServer(
    { plugins: [resolve(import.meta.dirname, ".."), TEST_MODEL_PROVIDER] },
    context,
  )
  t.after(() => server.close(context))
  const by = await owner(server, context)
  const root = await server.host.root(
    async (ctx) => (await ctx.get(Things, {})).pi({}, ctx),
    context,
  )
  const provider = await testModelProvider(
    server,
    { workspace: root, by, script: ["Hello from Pi"] },
    context,
  )
  const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const
  const session = await server.host.root(async (ctx) => {
    const made = await makeWorkspace(
      await ctx.get(Things, {}),
      SessionWorkspace,
      {
        workspace: root,
        name: "Snapshot test",
        input: { model },
        by: { kind: "person", person: by.person },
      },
      ctx,
    )
    return sessionOf(made.workspace)
  }, context)
  const target = { session, conversation: ROOT_CONVERSATION }
  const guest = await server.client(await person(server, { name: "Guest" }, context), context)
  await assert.rejects(
    guest.root((ctx) => ctx.get(Share, target), context),
    (error) => isChordError(error, "forbidden"),
  )

  const client = await server.client(by, context)
  await client.root(async (ctx) => {
    const feed = withTicks(await ctx.get(AgentConversation, target), "send", "read")
    assert.ok(feed)
    await feed.submit({ parts: ["Hi"], requestId: uuidv7(), whenBusy: "steer" }, ctx)
    await until(
      feed.view,
      (view) =>
        (view as ConversationView | null)?.entries.some((entry) => entry.kind === "pi.assistant") ??
        false,
      within("answer", ctx),
    )
    const share = await ctx.get(Share, target)
    const preview = await share.preview(ctx)
    assert.deepEqual(
      preview.map(({ role, text }) => [role, text]),
      [
        ["user", "Hi"],
        ["assistant", "Hello from Pi"],
      ],
    )
    const dir = await mkdtemp(join(tmpdir(), "roam-share-server-test-"))
    const before = process.env
    t.after(async () => {
      process.env = before
      await rm(dir, { recursive: true, force: true })
    })
    await writeFile(join(dir, "settings.json"), JSON.stringify({ sessionShareDestination: "gist" }))
    await writeFile(
      join(dir, "gh"),
      `#!/bin/sh
[ "$*" = 'auth status' ] && exit 0
[ "$1 $2 $3" = 'gist create --public=false' ] || exit 1
/bin/cp "$4" "$PI_CODING_AGENT_DIR/snapshot.html" || exit 1
echo https://gist.github.com/example/123abc
`,
      { mode: 0o700 },
    )
    process.env = {
      PATH: dir,
      HOME: dir,
      PI_CODING_AGENT_DIR: dir,
      PI_SHARE_VIEWER_URL: "https://viewer.example/path/?mode=dark",
    }
    await assert.rejects(share.publish([{ ...preview[0], text: "not reviewed" }], ctx))
    await assert.rejects(share.publish([{ ...preview[1], role: "output" }], ctx))
    await assert.rejects(share.publish([preview[0], preview[0]], ctx))
    assert.deepEqual(await share.publish([preview[1]], ctx), {
      url: "https://viewer.example/path/?mode=dark#123abc",
      gist: "https://gist.github.com/example/123abc",
    })
    const html = await readFile(join(dir, "snapshot.html"), "utf8")
    const data = /<script id="session-data" type="application\/json">([^<]+)</.exec(html)?.[1]
    assert.ok(data)
    const { entries } = JSON.parse(Buffer.from(data, "base64").toString())
    assert.equal(entries.length, 1)
    assert.equal(entries[0].parentId, null)
    assert.deepEqual(entries[0].message.content, [{ type: "text", text: "Hello from Pi" }])
  }, context)
})
