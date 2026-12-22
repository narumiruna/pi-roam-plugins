import { type Context, contribute, defineFacet, withTicks } from "@earendil-works/pi-roam/v1"
import { conversationKey } from "@earendil-works/pi-roam/v1/harness"
import {
  AgentDoc,
  defineDoc,
  defineExtension,
  GenerationTask,
  hook,
  type RunEndApi,
  type RunSummary,
  recordUsage,
  WorkerBusy,
} from "@earendil-works/pi-roam/v1/worker"
import {
  HarnessPlugins,
  type OpenHarness,
  SessionHarness,
  SessionSettings,
} from "@earendil-works/pi-roam/v1/worker/harness"
import { autoTitlePlugin } from "../plugin.ts"
import { firstMessageName, personText, readTitle, titlePrompt } from "./title.ts"

const LastTitle = defineDoc<{ name: string }>({
  kind: autoTitlePlugin.id("last-title"),
  scope: "session",
  version: 1,
  initial: () => ({ name: "" }),
  checkpointWhen: () => true,
})

type Turn = { run: RunSummary; api: RunEndApi }

export default defineFacet((host) => {
  contribute(host, autoTitlePlugin.id("worker"), (self) => {
    const settings = self.registry(SessionSettings)
    const harness = self.registry(SessionHarness)
    const pending = self.writable<Turn | undefined>(undefined)
    const isMain = (api: RunEndApi) => {
      const current = settings.value
      return (
        current?.known && !current.ended && current.main === conversationKey(api.conversationId)
      )
    }

    self.contribute(
      WorkerBusy,
      self.derive([pending], ([turn]) => (turn ? 1 : 0)),
    )
    self.contribute(HarnessPlugins, [
      defineExtension({
        name: autoTitlePlugin.id("titles"),
        hooks: [
          hook(GenerationTask, {
            onRunEnd(run, api) {
              if (run.kind === "answered" && run.reason === "answer" && !run.cut && isMain(api))
                pending.set({ run, api })
            },
          }),
        ],
      }),
    ])

    // A worker routine runs outside the main generation. Rapid replies coalesce
    // into the latest turn instead of queuing model requests or blocking sends.
    self.on(pending, async ({ value: turn }, ctx) => {
      if (!turn) return
      try {
        const { api } = turn
        const open = harness.value
        const here = withTicks(open?.objects?.here, "rename")
        if (!open || open.closing || !here || !isMain(api)) return
        const previous = (await api.snapshot(LastTitle, ctx))?.name
        const expected =
          previous ||
          firstMessageName((await api.entries({ order: "ascending" }, 20, undefined, ctx)).items)
        // Recheck ownership and the live name after the model call: a newer
        // turn, a manual rename or a lost grant takes precedence.
        const stillCurrent = () =>
          pending.value === turn &&
          isMain(api) &&
          harness.value === open &&
          !open.closing &&
          withTicks(open.objects?.here, "rename") === here &&
          here.state.value.kind === "live" &&
          here.info.value.name === expected
        if (!expected || !stillCurrent()) return
        const name = await suggestTitle(turn, previous, open, ctx)
        if (!name || name === expected || !stillCurrent()) return
        await here.setName({ name }, ctx)
        await open.durable.commit(async (tx) => {
          const last = await tx.doc(LastTitle)
          last.name = name
        }, ctx)
      } finally {
        if (pending.value === turn) pending.set(undefined)
      }
    })
  })
})

async function suggestTitle(
  { run, api }: Turn,
  previous: string | undefined,
  open: OpenHarness,
  ctx: Context,
) {
  const request = personText(await api.entry(run.first, ctx))
  if (!request.trim()) return
  const answer = (await api.entry(run.answer, ctx))?.model?.[0]
  if (answer?.role !== "assistant" || answer.stopReason !== "stop") return

  // The message's provider is a vendor name, not the session's provider ID.
  const choice = (await api.snapshot(AgentDoc, api.conversationId, ctx))?.model
  const model = choice && api.models.getModel(choice.provider, choice.modelId)
  if (!model) return
  const timeout = AbortSignal.timeout(20_000)
  const signal = ctx.abortSignal ? AbortSignal.any([ctx.abortSignal, timeout]) : timeout
  const result = await api.models
    .completeSimple(model, titlePrompt(previous, request, answer), {
      maxTokens: 256,
      maxRetries: 0,
      disableContinuation: true,
      signal,
    })
    .catch(() => undefined)
  if (!result || open.closing || ctx.abortSignal?.aborted) return
  const key = `${result.provider}/${result.model}`
  await open.durable.commit(
    (tx) => recordUsage(tx, api.conversationId, "models", key, result.usage),
    ctx,
  )
  return signal.aborted ? undefined : readTitle(result)
}
