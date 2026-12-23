import assert from "node:assert/strict"
import { resolve } from "node:path"
import { test } from "node:test"
import {
  BACKGROUND_CONTEXT as context,
  isChordError,
  sessionOf,
  until,
} from "@earendil-works/pi-roam/v1"
import { flowOf } from "@earendil-works/pi-roam/v1/auth"
import { builtInModelProvider } from "@earendil-works/pi-roam/v1/providers"
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets"
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server"
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth"
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions"
import {
  ids,
  owner,
  person,
  TEST_MODEL_PROVIDER,
  testModelProvider,
  testServer,
  within,
} from "@earendil-works/pi-roam/v1/testing"
import { week } from "../src/codex.ts"
import { Usage } from "../src/own.ts"

const Codex = builtInModelProvider("openai-codex")

test("only an owner can query the nearest scoped Codex login; only usage leaves the server", {
  timeout: 60000,
}, async (t) => {
  const server = await testServer(
    { plugins: [resolve(import.meta.dirname, ".."), TEST_MODEL_PROVIDER] },
    context,
  )
  t.after(() => server.close(context))
  const by = await owner(server, context)
  const guest = await person(server, { name: "Guest" }, context)
  const workspace = await server.host.root(
    async (ctx) => (await ctx.get(Things, {})).pi({}, ctx),
    context,
  )
  const chat = await testModelProvider(server, { workspace, by, script: [] }, context)
  const session = await server.host.root(
    async (ctx) =>
      makeWorkspace(
        await ctx.get(Things, {}),
        SessionWorkspace,
        {
          workspace,
          name: "Sample",
          by: { kind: "person", person: by.person },
          input: { model: { provider: chat, model: ids.model("faux-1"), thinking: "off" } },
        },
        ctx,
      ),
    context,
  )
  const target = { session: sessionOf(session.workspace), pane: "test" }
  const outsider = await server.client(guest, context)
  await assert.rejects(
    outsider.root((ctx) => ctx.get(Usage, target), context),
    (e) => isChordError(e, "forbidden"),
  )
  const client = await server.client(by, context)
  const refresh = () =>
    client.root(async (ctx) => {
      const usage = await ctx.get(Usage, target)
      await usage.refresh(ctx)
      return usage.report.value
    }, context)
  const requests: { url: URL; headers: Headers; redirect: RequestRedirect | undefined }[] = []
  t.mock.method(globalThis, "fetch", async (address: string, init: RequestInit) => {
    const url = new URL(address)
    requests.push({ url, headers: new Headers(init.headers), redirect: init.redirect })
    if (url.pathname.endsWith("/usage"))
      return Response.json({
        rate_limit: { primary_window: { used_percent: 22, limit_window_seconds: 18000 } },
        private: "do not return",
      })
    if (url.pathname.endsWith("/check"))
      return Response.json({ accounts: [{ id: "local", plan_type: "plus" }] })
    return Response.json({
      data: [
        { date: url.searchParams.get("end_date"), totals: { turns: 25 }, private: "do not return" },
      ],
    })
  })
  assert.deepEqual(await refresh(), { problem: "login" })
  async function addProvider(accountId: string, place = workspace) {
    const claims = { "https://api.openai.com/auth": { chatgpt_account_id: accountId } }
    const access = `test.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.test`
    await server.host.root(async (ctx) => {
      const vault = await ctx.get(OneThing, { kind: FileVaultKind.name })
      await until(vault.thing, Boolean, within("vault", ctx))
      const signIns = await ctx.get(CredentialSignIns, { person: by.person })
      const credential = {
        type: "oauth",
        access,
        accountId,
        refresh: "fake",
        expires: Date.now() + 3600000,
      }
      const attempt = await signIns.hold({ flow: flowOf(Codex), credential }, ctx)
      await makeThing(
        await ctx.get(Things, {}),
        Codex,
        {
          workspace: place,
          name: accountId,
          input: { attempt },
          by: { kind: "person", person: by.person },
        },
        ctx,
      )
    }, context)
    return access
  }
  await addProvider("global")
  const token = await addProvider("local", session.workspace)
  const result = await refresh()
  const dates = week(Date.now())
  assert.ok(result.checkedAt)
  assert.deepEqual(result, {
    checkedAt: result.checkedAt,
    limits: [{ period: "fiveHours", used: 22 }],
    history: dates.map((date, i) => ({ date, turns: i === 6 ? 25 : null })),
  })
  assert.equal(requests.length, 3)
  for (const { url, headers, redirect } of requests) {
    assert.equal(url.origin, "https://chatgpt.com")
    assert.equal(redirect, "error")
    assert.equal(headers.get("authorization"), `Bearer ${token}`)
    assert.equal(headers.get("chatgpt-account-id"), "local")
  }
  assert.deepEqual(requests.map(({ url }) => url.pathname).sort(), [
    "/backend-api/wham/accounts/check",
    "/backend-api/wham/analytics/daily-workspace-usage-counts",
    "/backend-api/wham/usage",
  ])
  const analytics = requests.find(({ url }) => url.pathname.includes("analytics"))
  assert.ok(analytics)
  assert.deepEqual(Object.fromEntries(analytics.url.searchParams), {
    start_date: dates[0],
    end_date: dates[6],
    group_by: "day",
    workspace_user: "true",
  })
  await addProvider("other", session.workspace)
  assert.deepEqual(await refresh(), { problem: "ambiguous" })
  assert.equal(requests.length, 3)
  assert.deepEqual(server.errors, [])
})
