import { defineFacet, forbidden, invalid, until, uuidv7 } from "@earendil-works/pi-roam/v1"
import { conversationId } from "@earendil-works/pi-roam/v1/harness"
import {
  admitBySessionAccess,
  defineExtension,
  defineTask,
  type Message,
  type UserMessage,
} from "@earendil-works/pi-roam/v1/worker"
import { HarnessPlugins, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness"
import { sideChatPlugin } from "../plugin.ts"
import { snapshot } from "./context.ts"
import { messages } from "./messages.ts"
import { answer, type Request } from "./model.ts"
import { SideChat, type Turn } from "./own.ts"

export default defineFacet((host, self) => {
  // The task runtime owns Roam's authorized models. Persist only an opaque ID,
  // never the question, transcript, or reply. A restart must not repeat a request.
  const requests = new Map<string, Request>()
  const Answer = defineTask<string, { phase: "answer" }, null>({
    name: sideChatPlugin.id("answer"),
    version: 1,
    initial: () => ({ phase: "answer" }),
    phases: {
      answer: async ({ input }, runtime, ctx) => {
        const request = requests.get(input)
        if (request)
          request.result = await answer(
            request,
            await runtime.agent(ctx),
            runtime.models,
            runtime.signal,
          )
        await runtime.commit(
          () => ({ status: "terminal", outcome: { status: "completed", result: null } }),
          ctx,
        )
      },
    },
    abort: (_task, runtime, ctx) =>
      runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), ctx),
  })
  self.contribute(HarnessPlugins, [
    defineExtension({ name: sideChatPlugin.id("tasks"), tasks: [Answer] }),
  ])

  host.serve(
    SideChat,
    ({ conversation }, _principal, _admitted, object) => {
      const harness = object.registry(SessionHarness)
      const turns = object.writable<Turn[]>([])
      const current = object.writable<Turn | null>(null)
      const history: Message[] = []
      return {
        turns: () => object.derive([turns], ([value]) => value),
        current: () => object.derive([current], ([value]) => value),
        ask: async (text, ctx) => {
          if (ctx.principal?.kind !== "person") throw forbidden("Side Chat requires a person")
          const question = text.trim()
          if (!question || current.value)
            throw invalid("args", "Expected one non-empty Side Chat question at a time")
          const id = uuidv7()
          current.set({ id, question, answer: "" })
          try {
            const open = await until(harness, (value) => value !== undefined, ctx)
            if (!open || open.closing) throw forbidden("Session closed")
            await open.ready(ctx)
            const source = await open.durable.conversation(conversationId(conversation), ctx)
            if (!source) throw invalid("args", "No such conversation")
            const excerpt = history.length
              ? ""
              : snapshot((await source.entries({ order: "descending" }, 100, undefined, ctx)).items)
            const user: UserMessage = {
              role: "user",
              content: excerpt
                ? `Conversation snapshot (quoted):\n${JSON.stringify(excerpt)}\n\nSide question: ${question}`
                : question,
              timestamp: Date.now(),
            }
            const request: Request = {
              messages: [...history, user],
              signal: ctx.abortSignal,
              preview: (answer) => current.set({ id, question, answer }),
            }
            requests.set(id, request)
            const task = await source.commit(
              (tx) =>
                tx.createTask(Answer, id, {
                  ownership: { kind: "conversation" },
                  background: true,
                  abandonOnRestart: true,
                }),
              ctx,
            )
            const result = await open.durable.waitForTask(task, ctx)
            ctx.abortSignal?.throwIfAborted()
            const response =
              result.state.outcome.status === "completed" ? request.result : undefined
            if (!response || typeof response === "string") {
              throw invalid("args", "Side Chat request failed", {
                message: messages.message(response ?? "failed"),
              })
            }
            history.push(user, response.reply)
            turns.set([...turns.value, { id, question, answer: response.answer }])
            return null
          } finally {
            requests.delete(id)
            current.set(null)
          }
        },
      }
    },
    { admit: admitBySessionAccess(SideChat), untraced: true },
  )
})
