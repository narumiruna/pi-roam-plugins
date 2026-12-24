import assert from "node:assert/strict"
import { it } from "node:test"
import {
  BACKGROUND_CONTEXT as context,
  type PiRoamPrincipal,
  type SessionId,
  sessionOf,
  type WorkspaceId,
  withTicks,
} from "@earendil-works/pi-roam/v1"
import { Project } from "@earendil-works/pi-roam/v1/coding"
import { callerKey, makeWorkspace, SessionAccess, Things } from "@earendil-works/pi-roam/v1/server"
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions"
import {
  ids,
  owner,
  person,
  ROOT_CONVERSATION,
  testServer,
} from "@earendil-works/pi-roam/v1/testing"
import { browserScope } from "../src/access.ts"

it("checks session, conversation membership and device access on every call", async (t) => {
  const server = await testServer({}, context)
  t.after(() => server.close(context))
  const user = await owner(server, context)
  const by = { kind: "person", person: user.person } as const
  const things = await server.host.get(Things, {}, context)
  t.after(() => things.release())
  const pi = await things.pi({}, context)
  const project = await makeWorkspace(
    things,
    Project,
    {
      workspace: pi,
      name: "Web",
      input: { folder: server.home },
      by,
    },
    context,
  )
  async function createSession(workspace: WorkspaceId, shared: boolean) {
    const made = await makeWorkspace(
      things,
      SessionWorkspace,
      {
        workspace,
        name: "Test",
        input: { shared },
        by,
      },
      context,
    )
    return sessionOf(made.workspace)
  }
  const session = await createSession(project.workspace, true)
  const worker = { kind: "worker", session } as const
  const scope = (
    principal: PiRoamPrincipal,
    at: SessionId = session,
    conversation = ROOT_CONVERSATION,
  ) =>
    server.host.root((ctx) => browserScope(things, at, conversation, ctx), context, { principal })
  const expected = {
    conversation: `${session}:${ROOT_CONVERSATION}`,
    agent: false,
    install: true,
  }
  const agentAccess = { ...expected, agent: true, install: false }
  assert.deepEqual(await scope(user), expected)
  assert.deepEqual(await scope(worker), agentAccess)
  const denied = /permission to message/
  const sub = ids.conversation("2")
  await assert.rejects(scope(user, session, sub), denied)
  const agentThing = await server.host.root(
    async (ctx) => {
      const access = await ctx.get(SessionAccess, { session, callerKey: callerKey(worker) })
      const thing = access.answer.value?.agentThing
      assert.ok(thing)
      const agent = await ctx.get(AgentKind.contract, { workspace: session, thing })
      const spawner = withTicks(agent, "spawn")
      assert.ok(spawner)
      await spawner.addAgent({ conversation: sub, name: "Reviewer" }, ctx)
      return thing
    },
    context,
    { principal: worker },
  )
  assert.deepEqual(await scope(worker, session, sub), {
    ...agentAccess,
    conversation: `${session}:${sub}`,
  })
  await server.host.root(
    async (ctx) => {
      const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: agentThing })
      const archiver = withTicks(agent, "archive")
      assert.ok(archiver)
      await archiver.archiveAgent({ conversation: sub, archived: true }, ctx)
    },
    context,
    { principal: user },
  )
  await assert.rejects(scope(worker, session, sub), denied)
  assert.deepEqual(await scope(worker), agentAccess)
  await assert.rejects(scope({ kind: "server" }), denied)
  const other = await createSession(pi, false)
  assert.notEqual((await scope(user, other)).conversation, expected.conversation)
  await assert.rejects(scope(worker, other), denied)

  const add = (name: string, role: "viewer" | "participant" | "editor") =>
    person(server, { name, in: [session], role }, context)
  await assert.rejects(scope(await add("Viewer", "viewer")), denied)
  const participant = await add("Participant", "participant")
  await assert.rejects(scope(participant), denied)
  assert.deepEqual(await scope(await add("Editor", "editor")), { ...expected, install: false })
  // Company changes nothing for those already here, and opens no other session.
  assert.deepEqual(await scope(user), expected)
  assert.deepEqual(await scope(worker), agentAccess)
  await assert.rejects(scope(participant, other), denied)
})
