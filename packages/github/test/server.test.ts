import assert from "node:assert/strict"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { test } from "node:test"
import {
  BACKGROUND_CONTEXT as context,
  isChordError,
  sessionOf,
  until,
  withTicks,
} from "@earendil-works/pi-roam/v1"
import { Machine, ThisDevice } from "@earendil-works/pi-roam/v1/environments"
import {
  callerKey,
  makeWorkspace,
  OneThing,
  SessionAccess,
  Things,
} from "@earendil-works/pi-roam/v1/server"
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions"
import {
  ids,
  owner,
  person,
  ROOT_CONVERSATION,
  testServer,
  within,
} from "@earendil-works/pi-roam/v1/testing"
import { GitHub } from "../src/own.ts"
import { localFolder } from "../src/server.ts"

test("only a placed folder on This device with Use can supply Git remotes", () => {
  const local = ids.thing("local", Machine)
  const remote = ids.thing("remote", Machine)
  const folder = ids.folder(resolve("."))
  const scope = {
    [local]: { kind: ThisDevice.name, ticks: ["use"] },
    [remote]: { kind: "pi.ssh.host", ticks: ["use"] },
  }
  assert.equal(localFolder({ machine: local, folder }, scope), folder)
  assert.equal(localFolder({ machine: remote, folder }, scope), undefined)
  assert.equal(localFolder(null, scope), undefined)
  assert.equal(localFolder({ machine: local, folder }, {}), undefined)
  scope[local].ticks = ["read"]
  assert.equal(localFolder({ machine: local, folder }, scope), undefined)
})

test("GitHub is owner-only and discovers the active conversation's current folder on each call", {
  timeout: 60_000,
}, async (t) => {
  const server = await testServer({ plugins: [resolve(import.meta.dirname, "..")] }, context)
  t.after(() => server.close(context))
  const user = await owner(server, context)
  const primary = join(server.home, "main worktree")
  const second = join(server.home, "other")
  await mkdir(primary)
  await mkdir(second)
  const { session, machine } = await server.host.root(async (ctx) => {
    const things = await ctx.get(Things, {})
    const one = await ctx.get(OneThing, { kind: ThisDevice.name })
    const device = await until(one.thing, Boolean, within("This device", ctx))
    const machine = ids.thing(device, Machine)
    const made = await makeWorkspace(
      things,
      SessionWorkspace,
      {
        workspace: await things.pi({}, ctx),
        name: "Sample",
        by: { kind: "person", person: user.person },
        input: { location: { kind: "folder", location: { machine, folder: primary } } },
      },
      ctx,
    )
    return { session: sessionOf(made.workspace), machine }
  }, context)

  const bin = join(server.home, "bin")
  const calls = join(server.home, "commands")
  await mkdir(bin)
  await writeFile(calls, "")
  async function fake(name: string, body: string) {
    await writeFile(
      join(bin, name),
      `#!${process.execPath}
      const args = process.argv.slice(2)
      require('node:fs').appendFileSync(${JSON.stringify(calls)}, '${name} ' + args.join(' ') + '\\n')
      ${body}`,
      { mode: 0o700 },
    )
  }
  await fake(
    "git",
    `
    const repo = args[1] === ${JSON.stringify(primary)} ? 'first' : 'second'
    process.stdout.write('remote.origin.url\\nhttps://github.com/demo/' + repo + '.git\\0')
  `,
  )
  await fake(
    "gh",
    `
    if (args.some(arg => arg.includes('demo/manual'))) console.log('[]')
    else { console.error('private token HTTP 403'); process.exitCode = 1 }
  `,
  )
  const env = process.env
  process.env = { ...env, PATH: bin, GH_CONFIG_DIR: bin, GH_TOKEN: "mock", GITHUB_TOKEN: "mock" }
  t.after(() => {
    process.env = env
  })

  const target = { session, conversation: ROOT_CONVERSATION }
  const guest = await person(server, { name: "Guest", in: [session], role: "editor" }, context)
  const outsider = await server.client(guest, context)
  await assert.rejects(
    outsider.root((ctx) => ctx.get(GitHub, target), context),
    (error) => isChordError(error, "forbidden"),
  )
  const worker = { kind: "worker", session } as const
  await assert.rejects(
    server.host.root((ctx) => ctx.get(GitHub, target), context, { principal: worker }),
    (error) => isChordError(error, "forbidden"),
  )
  const sub = ids.conversation("2")
  const thing = await server.host.root(
    async (ctx) => {
      const access = await ctx.get(SessionAccess, { session, callerKey: callerKey(worker) })
      const thing = access.answer.value?.agentThing
      assert.ok(thing)
      const spawner = withTicks(
        await ctx.get(AgentKind.contract, { workspace: session, thing }),
        "spawn",
      )
      assert.ok(spawner)
      await spawner.addAgent({ conversation: sub, name: "Reviewer" }, ctx)
      return thing
    },
    context,
    { principal: worker },
  )
  const client = await server.client(user, context)
  await client.root(async (ctx) => {
    const main = await ctx.get(GitHub, target)
    const child = await ctx.get(GitHub, { session, conversation: sub })
    const missing = await ctx.get(GitHub, { session, conversation: ids.conversation("3") })
    const absent = await ctx.get(GitHub, { ...target, session: ids.session("not-a-session") })
    const repo = "not/a/repo"
    assert.deepEqual(await main.list({ repo, kind: "issue", page: 1 }, ctx), { error: "invalid" })
    assert.deepEqual(await main.detail({ repo, kind: "pr", id: 1 }, ctx), { error: "invalid" })
    assert.deepEqual(await main.log({ repo, run: 1, attempt: 1, job: 1, failed: true }, ctx), {
      error: "invalid",
    })
    assert.deepEqual(await absent.repositories(ctx), { repos: [] })
    assert.deepEqual(await missing.repositories(ctx), { repos: [] })
    assert.equal(await readFile(calls, "utf8"), "")
    assert.deepEqual(await main.repositories(ctx), { repos: ["demo/first"] })
    assert.deepEqual(await child.repositories(ctx), { repos: ["demo/first"] })
    const agent = withTicks(
      await ctx.get(AgentKind.contract, { workspace: session, thing }),
      "configure",
      "archive",
    )
    assert.ok(agent)
    await agent.moveLocation({ conversation: sub, location: { machine, folder: second } }, ctx)
    assert.deepEqual(await child.repositories(ctx), { repos: ["demo/second"] })
    assert.deepEqual(await main.repositories(ctx), { repos: ["demo/first"] })
    await agent.archiveAgent({ conversation: sub, archived: true }, ctx)
    assert.deepEqual(await child.repositories(ctx), { repos: [] })
    await agent.moveLocation({ conversation: ROOT_CONVERSATION, location: null }, ctx)
    assert.deepEqual(await main.repositories(ctx), { repos: [] })
    const manual = { repo: "demo/manual", kind: "issue", page: 1 } as const
    assert.deepEqual(await child.list(manual, ctx), { error: "denied" })
    assert.deepEqual(await main.list(manual, ctx), { rows: [], more: false })
    assert.deepEqual(await main.list({ ...manual, repo: "demo/private" }, ctx), { error: "denied" })
    assert.deepEqual(
      (await readFile(calls, "utf8"))
        .trim()
        .split("\n")
        .map((line) => line.split(" ")[0]),
      ["git", "git", "git", "git", "gh", "gh"],
    )
    // Round-trip GitHub IDs beyond 32 bits through the real contract and CLI boundary.
    const run = 12000000001
    const job = 98000000002
    await fake(
      "gh",
      `
      const route = args.at(-1)
      const job = {id:${job},run_id:${run},run_attempt:2,conclusion:'failure',name:'Browser tests'}
      if(route==='repos/demo/manual/actions/runs/${run}/attempts/2')console.log(JSON.stringify({id:${run},run_number:581,run_attempt:2,conclusion:'failure',name:'CI'}))
      else if(route==='repos/demo/manual/actions/runs/${run}/attempts/2/jobs?per_page=100')console.log(JSON.stringify({jobs:[job]}))
      else if(route==='repos/demo/manual/actions/jobs/${job}')console.log(JSON.stringify(job))
      else if(route==='--log-failed')console.log('draft.spec.ts:42')
      else process.exitCode=1
    `,
    )
    const result = await main.detail({ repo: manual.repo, kind: "run", id: run, attempt: 2 }, ctx)
    assert.ok("jobs" in result)
    assert.equal(result.number, 581)
    assert.equal(result.jobs?.[0]?.id, job)
    assert.deepEqual(
      await main.log({ repo: manual.repo, run, job, attempt: 2, failed: true }, ctx),
      { text: "draft.spec.ts:42", truncated: false },
    )
    await rm(join(bin, "gh"))
    assert.deepEqual(await main.list(manual, ctx), { error: "missing" })
  }, context)
  assert.deepEqual(server.errors, [])
})
