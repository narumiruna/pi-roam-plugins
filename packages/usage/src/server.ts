import {
  defineFacet,
  idOf,
  type ThingId,
  withAbortSignal,
  withTicks,
} from "@earendil-works/pi-roam/v1"
import { builtInModelProvider, NO_CONFIG } from "@earendil-works/pi-roam/v1/providers"
import { admitOwner, givesTo, ServerRuntime } from "@earendil-works/pi-roam/v1/server"
import { loadCodex } from "./codex.ts"
import { type Report, Usage } from "./own.ts"

const Codex = builtInModelProvider("openai-codex")

export default defineFacet((host) => {
  host.serve(
    Usage,
    ({ session }, _principal, _admission, self) => {
      const runtime = self.registry(ServerRuntime)
      const scope = givesTo(self, session, { kind: "agent", session })
      const report = self.writable<Report>({})
      let revision = 0
      function select() {
        const [first, other] = Object.entries(scope.value)
          .filter(([, row]) => row.kind === Codex.name && row.ticks.includes("use"))
          .sort(([, a], [, b]) => a.depth - b.depth)
        if (!first) return { problem: "login" } as const
        if (other && other[1].depth === first[1].depth) return { problem: "ambiguous" } as const
        const thing = idOf(Codex, { ...first[1], thing: first[0] as ThingId })
        return thing ? { thing } : ({ problem: "login" } as const)
      }
      return {
        report: self.derive([report], ([value]) => value),
        refresh: async (ctx) => {
          const current = ++revision
          report.set({})
          const deadline = AbortSignal.timeout(15_000)
          const work = withAbortSignal(deadline, ctx)
          const update = (next: Report) => {
            if (current === revision && !ctx.abortSignal?.aborted) report.set(next)
          }
          try {
            const selected = select()
            if (!selected.thing) {
              update({ problem: selected.problem })
              return null
            }
            const params = { workspace: session, thing: selected.thing }
            const provider = withTicks(await ctx.get(Codex.contract, params), "manage", "configure")
            const valid = () =>
              select().thing === params.thing &&
              provider?.info.value.status === "signedIn" &&
              provider.info.value.method === "oauth" &&
              provider.config.value.revision === NO_CONFIG
            if (!valid()) {
              update({ problem: "login" })
              return null
            }
            // The browser cannot authorize a model. Keep the credential on the server for this refresh only.
            const { auth } = await runtime.value.host.root(async (server) => {
              const ref = withTicks(await server.get(Codex.contract, params), "use")
              if (!ref) throw new Error("Codex unavailable")
              return ref.authorize({}, server)
            }, work)
            if (!valid()) {
              update({ problem: "login" })
              return null
            }
            await loadCodex(auth, work.abortSignal ?? deadline, (section) => {
              update(valid() ? { ...report.value, ...section } : { problem: "login" })
            })
            if (!report.value.problem) update({ ...report.value, checkedAt: Date.now() })
          } catch {
            update({ problem: deadline.aborted ? "timeout" : "login" })
          }
          return null
        },
      }
    },
    { admit: admitOwner, untraced: true },
  )
})
