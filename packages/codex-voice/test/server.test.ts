import assert from "node:assert/strict"
import { resolve } from "node:path"
import { test } from "node:test"
import { BACKGROUND_CONTEXT as context, isChordError, until } from "@earendil-works/pi-roam/v1"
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
import { MAX_BYTES, UPLOAD, Voice } from "../src/own.ts"

const Codex = builtInModelProvider("openai-codex")

test("owner-only uploads use the scoped Roam Codex login and return only the transcript", {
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
  const target = { workspace, agents: "new" } as const
  const outsider = await server.client(guest, context)
  await assert.rejects(
    outsider.root((ctx) => ctx.get(Voice, target), context),
    (e) => isChordError(e, "forbidden"),
  )
  const client = await server.client(by, context)
  const prepare = () =>
    client.root(async (ctx) => (await ctx.get(Voice, target)).prepare(ctx), context)
  await assert.rejects(prepare(), (e) => isChordError(e, "invalid"))

  const accountId = "test-account"
  const claims = { "https://api.openai.com/auth": { chatgpt_account_id: accountId } }
  const access = `test.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.test`
  const realFetch = globalThis.fetch
  let sent: RequestInit | undefined
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://chatgpt.com/backend-api/transcribe")
    sent = init
    return Response.json({ text: "  voice test  ", extra: "private" })
  })
  async function addProvider(place = workspace) {
    return server.host.root(async (ctx) => {
      const vault = await ctx.get(OneThing, { kind: FileVaultKind.name })
      await until(vault.thing, Boolean, within("vault", ctx))
      const logins = await ctx.get(CredentialSignIns, { person: by.person })
      const credential = {
        type: "oauth",
        access,
        refresh: "fake",
        accountId,
        expires: Date.now() + 3_600_000,
      }
      const attempt = await logins.hold({ flow: flowOf(Codex), credential }, ctx)
      return makeThing(
        await ctx.get(Things, {}),
        Codex,
        {
          workspace: place,
          name: "Voice test",
          input: { attempt },
          by: { kind: "person", person: by.person },
        },
        ctx,
      )
    }, context)
  }
  const { thing } = await addProvider()
  assert.equal(await prepare(), thing)
  const path = `${UPLOAD}/new/${workspace}/${thing}`
  const url = await client.root(
    async (ctx) => (await ctx.get(Voice, target)).uploadUrl(thing, ctx),
    context,
  )
  assert.equal(url.split("?")[0], path)
  assert.ok(!url.includes(access))
  const upload = (token: string, size: number) =>
    realFetch(`http://127.0.0.1:${server.port}${path}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}` },
      body: new Uint8Array(size).fill(1),
    })
  assert.equal((await upload(server.token(guest), 24000)).status, 403)
  const token = server.token(by)
  assert.equal((await upload(token, MAX_BYTES + 1)).status, 413)
  const pcmSize = 2 * 1024 * 1024
  const response = await upload(token, pcmSize)
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { text: "voice test" })
  assert.ok(sent)
  assert.equal(sent.redirect, "error")
  const headers = new Headers(sent.headers)
  assert.equal(headers.get("authorization"), `Bearer ${access}`)
  assert.equal(headers.get("chatgpt-account-id"), accountId)
  assert.ok(sent.body instanceof FormData)
  const file = sent.body.get("file")
  assert.ok(file instanceof File)
  assert.equal(file.size, 44 + pcmSize)
  assert.equal(file.name, "audio.wav")
  assert.equal(file.type, "audio/wav")
  const wav = Buffer.from(await file.arrayBuffer())
  assert.equal(wav.toString("ascii", 0, 4), "RIFF")
  assert.equal(wav.readUInt32LE(24), 24000)
  assert.equal(wav.readUInt32LE(40), pcmSize)
  assert.equal(wav[44], 1)

  // A session using another chat model inherits Codex unless it has a closer login.
  const chat = await testModelProvider(server, { workspace, by, script: [] }, context)
  const session = await server.host.root(
    async (ctx) =>
      makeWorkspace(
        await ctx.get(Things, {}),
        SessionWorkspace,
        {
          workspace,
          name: "Voice session",
          by: { kind: "person", person: by.person },
          input: { model: { provider: chat, model: ids.model("faux-1"), thinking: "off" } },
        },
        ctx,
      ),
    context,
  )
  const inSession = () =>
    client.root(async (ctx) => {
      const voice = await ctx.get(Voice, { workspace: session.workspace, agents: "own" })
      return voice.prepare(ctx)
    }, context)
  assert.equal(await inSession(), thing)
  const local = await addProvider(session.workspace)
  assert.equal(await inSession(), local.thing)
  await addProvider()
  assert.equal(await inSession(), local.thing)
  await assert.rejects(prepare(), (e) => isChordError(e, "invalid"))
  assert.deepEqual(await (await upload(token, 24000)).json(), { error: "login" })
  assert.deepEqual(server.errors, [])
})
