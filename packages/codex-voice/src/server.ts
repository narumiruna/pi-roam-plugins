import {
  type Ctx,
  contribute,
  defineFacet,
  forbidden,
  idOf,
  invalid,
  isChordError,
  type PiRoamPrincipal,
  sessionOf,
  type ThingId,
  type WorkspaceId,
  withAbortSignal,
  withTicks,
} from "@earendil-works/pi-roam/v1"
import { builtInModelProvider, NO_CONFIG } from "@earendil-works/pi-roam/v1/providers"
import {
  abortWhenLost,
  admitOwner,
  givesTo,
  Http,
  type HttpRequest,
  type HttpResponse,
  NEW_AGENTS,
  ServerRuntime,
} from "@earendil-works/pi-roam/v1/server"
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in"
import { voicePlugin } from "../plugin.ts"
import { messages } from "./messages.ts"
import { MAX_BYTES, UPLOAD, Voice } from "./own.ts"
import { transcribe } from "./transcribe.ts"

const Codex = builtInModelProvider("openai-codex")

function loginRequired() {
  return invalid("args", "narumiruna.codex-voice: no usable Codex login", {
    message: messages.message("login"),
  })
}

export default defineFacet((host) => {
  host.serve(
    Voice,
    ({ workspace, agents }, _principal, _admission, self) => {
      const runtime = self.registry(ServerRuntime)
      const signIns = self.get(SignIns, {})
      const scope = givesTo(
        self,
        workspace,
        agents === "own" ? { kind: "agent", session: sessionOf(workspace) } : NEW_AGENTS,
      )

      async function login(ctx: Ctx<PiRoamPrincipal>) {
        const candidates = Object.entries(scope.value)
          .filter(([, row]) => row.kind === Codex.name && row.ticks.includes("use"))
          .sort(([, a], [, b]) => a.depth - b.depth)
        const [nearest, other] = candidates
        if (!nearest) throw loginRequired()
        if (other && other[1].depth === nearest[1].depth) {
          throw invalid("args", "narumiruna.codex-voice: ambiguous provider", {
            message: messages.message("ambiguous"),
          })
        }
        const [id, row] = nearest
        const provider = idOf(Codex, { ...row, thing: id as ThingId })
        if (!provider) throw loginRequired()
        const ref = withTicks(
          await ctx.get(Codex.contract, { workspace, thing: provider }),
          "manage",
          "configure",
        )
        // Roam allows authorization without a model only for a provider with no overrides.
        if (
          ref?.info.value.status !== "signedIn" ||
          ref.info.value.method !== "oauth" ||
          ref.config.value.revision !== NO_CONFIG
        ) {
          throw loginRequired()
        }
        return provider
      }

      return {
        prepare: login,
        uploadUrl: async (provider, ctx) => {
          const { principal } = ctx
          if (principal?.kind !== "person" || !principal.signIn)
            throw forbidden("narumiruna.codex-voice: sign-in required")
          if ((await login(ctx)) !== provider) throw loginRequired()
          const path = [
            UPLOAD,
            agents,
            encodeURIComponent(workspace),
            encodeURIComponent(provider),
          ].join("/")
          return (await signIns.urlToken({ signIn: principal.signIn, path }, ctx)).url
        },
        transcribe: async ({ provider, pcm }, ctx) => {
          const deadline = AbortSignal.timeout(30_000)
          const work = withAbortSignal(deadline, ctx)
          try {
            const selected = await login(ctx)
            if (selected !== provider) return { error: "login" }
            // Authorize is unavailable to browser principals. Only the server uses it, for this one request.
            const { auth } = await runtime.value.host.root(async (server) => {
              const ref = withTicks(
                await server.get(Codex.contract, { workspace, thing: selected }),
                "use",
              )
              if (!ref) throw loginRequired()
              return ref.authorize({}, server)
            }, work)
            if (!scope.value[provider]?.ticks.includes("use")) return { error: "login" }
            return transcribe(pcm, auth, work.abortSignal ?? deadline)
          } catch {
            return { error: deadline.aborted ? "timeout" : "login" }
          }
        },
      }
    },
    { admit: admitOwner, untraced: true },
  )

  // Two minutes of PCM exceed the page's 1 MiB WebSocket limit. Use Roam's single-use upload URLs.
  contribute(host, voicePlugin.id("upload"), (self) => {
    self.contribute(Http, { routes: { [`PUT ${UPLOAD}/:agents/:workspace/:provider`]: upload } })
  })
})

async function upload(request: HttpRequest, ctx: Ctx): Promise<HttpResponse> {
  const { workspace, agents, provider } = request.params
  if (!workspace || !provider || (agents !== "own" && agents !== "new"))
    return { kind: "error", status: 400 }
  const lost = new AbortController()
  try {
    const voice = await ctx.get(Voice, { workspace: workspace as WorkspaceId, agents })
    abortWhenLost(voice, "transcribe", lost, ctx)
    const chunks = []
    for await (const chunk of request.body(MAX_BYTES)) {
      lost.signal.throwIfAborted()
      chunks.push(chunk)
    }
    const value = await voice.transcribe(
      { provider: provider as ThingId, pcm: Buffer.concat(chunks) },
      withAbortSignal(lost.signal, ctx),
    )
    return { kind: "json", value, headers: { "Cache-Control": "no-store" } }
  } catch (error) {
    if (lost.signal.aborted || isChordError(error, "forbidden"))
      return { kind: "error", status: 403 }
    throw error
  }
}
