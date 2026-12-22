import assert from "node:assert/strict"
import { resolve } from "node:path"
import { test } from "node:test"
import {
  BACKGROUND_CONTEXT as context,
  sessionOf,
  until,
  uuidv7,
  withTicks,
} from "@earendil-works/pi-roam/v1"
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server"
import { AgentConversation, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions"
import {
  callAnswer,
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
import { SideChat } from "../src/own.ts"

test("Side Chat uses the session model, keeps follow-ups per pane and leaves the transcript untouched", {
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
    {
      workspace: root,
      by,
      script: ["First reply", "Follow-up reply", callAnswer("read", { path: "notes" })],
    },
    context,
  )
  const session = await server.host.root(async (ctx) => {
    const made = await makeWorkspace(
      await ctx.get(Things, {}),
      SessionWorkspace,
      {
        workspace: root,
        name: "Side Chat test",
        input: { model: { provider, model: ids.model("faux-1"), thinking: "off" } },
        by: { kind: "person", person: by.person },
      },
      ctx,
    )
    return sessionOf(made.workspace)
  }, context)
  const target = { session, conversation: ROOT_CONVERSATION }
  const viewer = await person(server, { name: "Reader", in: [session], role: "viewer" }, context)
  const readOnly = await server.client(viewer, context)
  await readOnly.root(async (ctx) => {
    const ref = await ctx.get(SideChat, { ...target, pane: "one" })
    assert.equal(withTicks(ref, "send"), undefined)
  }, context)
  const client = await server.client(by, context)
  await client.root(async (ctx) => {
    const feed = withTicks(await ctx.get(AgentConversation, target), "send", "read")
    assert.ok(feed)
    await feed.submit({ parts: ["Main task"], requestId: uuidv7(), whenBusy: "steer" }, ctx)
    await until(
      feed.view,
      (view) =>
        (view as ConversationView | null)?.entries.some((entry) => entry.kind === "pi.assistant") ??
        false,
      within("main reply", ctx),
    )
    const before = await feed.entries({ limit: 100 }, ctx)
    const side = withTicks(await ctx.get(SideChat, { ...target, pane: "one" }), "send")
    assert.ok(side)
    await side.ask("Why?", ctx)
    await side.ask("Tell me more", ctx)
    // An unsolicited tool request isn't executed or added to the thread.
    await assert.rejects(side.ask("Can you fetch my notes?", ctx))
    assert.deepEqual(
      side.turns.value.map(({ question, answer }) => [question, answer]),
      [
        ["Why?", "First reply"],
        ["Tell me more", "Follow-up reply"],
      ],
    )
    assert.equal(side.current.value, null)
    const fresh = withTicks(await ctx.get(SideChat, { ...target, pane: "two" }), "send")
    assert.ok(fresh)
    assert.deepEqual(fresh.turns.value, [])
    assert.deepEqual(await feed.entries({ limit: 100 }, ctx), before)
  }, context)
})
