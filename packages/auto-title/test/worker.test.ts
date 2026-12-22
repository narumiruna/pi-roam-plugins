import assert from "node:assert/strict"
import { resolve } from "node:path"
import { test } from "node:test"
import {
  BACKGROUND_CONTEXT as context,
  sessionOf,
  until,
  uuidv7,
  Workspace,
  withTicks,
} from "@earendil-works/pi-roam/v1"
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server"
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions"
import {
  ids,
  owner,
  ROOT_CONVERSATION,
  TEST_MODEL_PROVIDER,
  testModelProvider,
  testServer,
  within,
} from "@earendil-works/pi-roam/v1/testing"
import type { ConversationView } from "@earendil-works/pi-roam/v1/web"
import { inEffectAt } from "@earendil-works/pi-roam/v1/worker/harness"

test("updates the real session title without posting to the chat, and respects a rename", {
  timeout: 60000,
}, async (t) => {
  let server = await testServer(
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
    { workspace: root, by, script: ["「自動更新對話標題」", "Second reply", "Third reply"] },
    context,
  )
  // Each standalone title request starts a fresh context, so the faux provider
  // returns its first scripted response even for later turns.
  const second = await testModelProvider(
    server,
    { workspace: root, by, name: "Other", script: ["搜尋對話紀錄", "Search reply"] },
    context,
  )
  const session = await server.host.root(async (ctx) => {
    const made = await makeWorkspace(
      await ctx.get(Things, {}),
      SessionWorkspace,
      {
        workspace: root,
        name: "Session",
        input: {
          nameFromFirstMessage: true,
          model: { provider, model: ids.model("faux-1"), thinking: "off" },
        },
        by: { kind: "person", person: by.person },
      },
      ctx,
    )
    return sessionOf(made.workspace)
  }, context)
  const first = await server.client(by, context)
  await first.root(async (ctx) => {
    const place = await ctx.get(Workspace, { workspace: session })
    const feed = withTicks(
      await ctx.get(AgentConversation, { session, conversation: ROOT_CONVERSATION }),
      "send",
    )
    assert.ok(feed)
    await feed.submit(
      {
        parts: ["幫我做一個 plugin 會自動更新 chat title"],
        requestId: uuidv7(),
        whenBusy: "steer",
      },
      ctx,
    )
    await until(
      place.info,
      ({ name }) => name === "自動更新對話標題",
      within("generated title", ctx),
    )
    const agent = withTicks(await inEffectAt(place, undefined, AgentKind, ctx), "configure")
    assert.ok(agent)
    await agent.setModel(
      {
        conversation: ROOT_CONVERSATION,
        model: { provider: second, model: ids.model("faux-1"), thinking: "off" },
      },
      ctx,
    )
  }, context)
  assert.deepEqual(server.errors, [])
  server = await server.restart(context)
  const client = await server.client(by, context)
  await client.root(async (ctx) => {
    const place = withTicks(await ctx.get(Workspace, { workspace: session }), "rename")
    const feed = withTicks(
      await ctx.get(AgentConversation, { session, conversation: ROOT_CONVERSATION }),
      "send",
      "read",
    )
    assert.ok(place && feed)
    const send = async (text: string, count: number) => {
      await feed.submit({ parts: [text], requestId: uuidv7(), whenBusy: "steer" }, ctx)
      await until(
        feed.view,
        (view) =>
          (view as ConversationView | null)?.entries.filter(
            (entry) => entry.kind === "pi.assistant",
          ).length === count,
        within(`reply ${count}`, ctx),
      )
    }
    await send("怎麼搜尋歷史訊息？", 2)
    await until(
      place.info,
      ({ name }) => name === "搜尋對話紀錄",
      within("updated title after restart", ctx),
    )
    await place.setName({ name: "My own title" }, ctx)
    const agent = withTicks(await inEffectAt(place, undefined, AgentKind, ctx), "configure")
    assert.ok(agent)
    await agent.setModel(
      {
        conversation: ROOT_CONVERSATION,
        model: { provider, model: ids.model("faux-1"), thinking: "off" },
      },
      ctx,
    )
    await send("Now let's talk about something else", 3)
    const entries = (feed.view.value as ConversationView).entries
    assert.deepEqual(
      entries
        .filter((entry) => entry.kind === "pi.assistant")
        .map((entry) => entry.model?.[0]?.content),
      ["「自動更新對話標題」", "Search reply", "Third reply"].map((text) => [
        { type: "text", text },
      ]),
    )
  }, context)
  assert.deepEqual(server.errors, [])
  server = await server.restart(context)
  await server.host.root(async (ctx) => {
    const place = await ctx.get(Workspace, { workspace: session })
    assert.equal(place.info.value.name, "My own title")
  }, context)
})
