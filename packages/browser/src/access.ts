import {
  type Ctx,
  forbidden,
  type PiRoamPrincipal,
  type Reference,
  type SessionId,
  until,
} from "@earendil-works/pi-roam/v1"
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments"
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness"
import { callerKey, SessionAccess, type Things } from "@earendil-works/pi-roam/v1/server"
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions"
import { messages } from "./messages.ts"
import type { Access } from "./protocol.ts"

function denied() {
  return forbidden(
    "Browser requires permission to message this session and access to a working folder on This device.",
    {
      message: messages.message("denied"),
    },
  )
}

// Check the current session and device on every call, including requests for frames.
export async function browserScope(
  things: Reference<typeof Things>,
  session: SessionId,
  conversation: ConversationKey,
  ctx: Ctx<PiRoamPrincipal>,
): Promise<Access> {
  const principal = ctx.principal
  if (!principal || principal.kind === "server") throw denied()
  if (principal.kind === "worker" && principal.session !== session) throw denied()

  const caller = callerKey(principal)
  const access = await ctx.get(SessionAccess, { session, callerKey: caller })
  const answer = await until(access.answer, (value) => value !== undefined, ctx)
  if (!answer?.ticks.includes(principal.kind === "person" ? "send" : "read")) throw denied()

  const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: answer.agentThing })
  const main = agent.main.value
  if (main === null) throw denied()
  if (conversation !== main) {
    const { rows } = await until(agent.subagents, (value) => value !== undefined, ctx)
    if (!rows.some((row) => row.conversation === conversation)) throw denied()
  }
  // Settings reflect a move immediately; the worker's most recent report may still name the old folder.
  const { rows } = await until(agent.settings, (value) => value !== undefined, ctx)
  const chosen = (key: ConversationKey) => rows.find((row) => row.conversation === key)?.location
  const own = chosen(conversation)
  const primary = chosen(main)
  const location = own !== undefined ? own : primary !== undefined ? primary : agent.location.value
  if (!location) throw denied()
  const machine = await things.answerOf(
    { workspace: session, thing: location.machine, callerKey: caller },
    ctx,
  )
  if (
    machine?.kind !== ThisDevice.name ||
    !machine.ticks.includes(principal.kind === "worker" ? "work" : "use")
  ) {
    throw denied()
  }
  ctx.abortSignal?.throwIfAborted()
  return {
    conversation: `${session}:${conversation}`,
    agent: principal.kind === "worker",
    install: principal.kind === "person" && principal.person === (await things.owner({}, ctx)),
  }
}
