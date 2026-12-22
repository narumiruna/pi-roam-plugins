import assert from "node:assert/strict"
import { resolve } from "node:path"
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
import { Share } from "../own.ts"

test("only an owner can access sharing, and the preview reads the session's actual conversation", {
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
    assert.deepEqual(
      (await share.preview(ctx)).map(({ role, text }) => [role, text]),
      [
        ["user", "Hi"],
        ["assistant", "Hello from Pi"],
      ],
    )
  }, context)
})
