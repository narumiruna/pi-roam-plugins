import { type Ctx, defineFacet, until, withAbortSignal } from "@earendil-works/pi-roam/v1"
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments"
import type { Location } from "@earendil-works/pi-roam/v1/harness"
import {
  admitOwner,
  callerKey,
  callerOfPrincipal,
  givesTo,
  SessionAccess,
} from "@earendil-works/pi-roam/v1/server"
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions"
import { CliError, repositories } from "./cli.ts"
import { detail, list, log } from "./github.ts"
import { GitHub, type Result } from "./own.ts"
import { validRepo } from "./repo.ts"

export function localFolder(
  location: Location | null,
  scope: Readonly<Record<string, { kind: string; ticks: readonly string[] }>>,
) {
  if (!location) return
  const machine = scope[location.machine]
  if (machine?.kind === ThisDevice.name && machine.ticks.includes("use")) return location.folder
}

export default defineFacet((host) => {
  host.serve(
    GitHub,
    ({ session, conversation }, principal, _admission, self) => {
      const access = self.get(SessionAccess, { session, callerKey: callerKey(principal) }).answer
      const scope = givesTo(self, session, callerOfPrincipal(principal))
      async function currentAgent(ctx: Ctx) {
        const answer = access.value
        if (!answer?.ticks.includes("read")) return
        const agent = await ctx.get(AgentKind.contract, {
          workspace: session,
          thing: answer.agentThing,
        })
        const main = agent.main.value
        if (!main) return
        if (conversation !== main) {
          const { rows } = await until(agent.subagents, (value) => value !== undefined, ctx)
          if (!rows.some((row) => row.conversation === conversation)) return
        }
        return { agent, main }
      }

      function query<Q extends { repo: string }, T>(
        load: (query: Q, signal: AbortSignal) => Promise<T>,
      ) {
        return async (input: Q, ctx: Ctx): Promise<Result<T>> => {
          if (!validRepo(input.repo)) return { error: "invalid" }
          const deadline = AbortSignal.timeout(30_000)
          const work = withAbortSignal(deadline, ctx)
          try {
            if (!(await currentAgent(ctx))) return { error: "denied" }
            return await load(input, work.abortSignal ?? deadline)
          } catch (error) {
            if (deadline.aborted) return { error: "timeout" }
            return { error: error instanceof CliError ? error.problem : "failed" }
          }
        }
      }

      return {
        repositories: async (ctx) => {
          const active = await currentAgent(ctx)
          if (!active) return { repos: [] }
          const { agent, main } = active
          // Use the same choices as useConversationLocation, not a worker report from before a move.
          const { rows } = await until(agent.settings, (value) => value !== undefined, ctx)
          const own = rows.find((row) => row.conversation === conversation)?.location
          const primary = rows.find((row) => row.conversation === main)?.location
          const location =
            own !== undefined ? own : primary !== undefined ? primary : agent.location.value
          const folder = localFolder(location, scope.value)
          return { repos: folder ? await repositories(folder, ctx.abortSignal) : [] }
        },
        list: query(list),
        detail: query(detail),
        log: query(log),
      }
    },
    { admit: admitOwner, untraced: true },
  )
})
