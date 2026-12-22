import assert from "node:assert/strict"
import { test } from "node:test"
import { allow, constant, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1"
import { ids, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing"
import { insertText, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page"
import { useRegistry } from "@earendil-works/pi-roam/v1/web"
import {
  SessionCommands,
  SessionParts,
  SessionSideProvider,
} from "@earendil-works/pi-roam/v1/web/transcript"
import { waitFor } from "@testing-library/dom"
import { useState } from "react"
import { SideChat, type Turn } from "../src/own.ts"
import sideChatWeb from "../web.tsx"

const target = { session: ids.session("s1"), conversation: ROOT_CONVERSATION }

function Session() {
  const [opened, setOpened] = useState("")
  const part = useRegistry(SessionParts)?.find((p) => p.part === opened)
  if (part?.slot === "side") {
    assert.equal(part.placement, "beside")
    assert.equal(part.opens, "menu")
    assert.equal(part.keepMounted, true)
  }
  return (
    <SessionSideProvider
      value={{
        area: "test",
        open: (token: string | { part: string }) => {
          if (typeof token !== "string") setOpened(token.part)
        },
      }}
    >
      <SessionCommands {...target} />
      <textarea aria-label="Main draft" defaultValue="Stay here" />
      {part?.slot === "side" && <part.component {...target} piece={[]} onPiece={() => {}} />}
    </SessionSideProvider>
  )
}

test("Ctrl+K opens the side pane; sending and stopping a follow-up leave the main draft alone", async (t) => {
  const questions: string[] = []
  let stopped = false
  const page = await pageStandIns(
    {
      as: { person: ids.person("owner"), name: "Owner", owner: true },
      builtIns: ["commands", "things", "transcript", "mentions", "preferences"],
      facets: [{ name: "narumiruna.side-chat", facet: sideChatWeb }],
      serve: [
        {
          session: target.session,
          serve(host) {
            host.serve(
              SideChat,
              ({ session, conversation }, _principal, _admitted, self) => {
                assert.deepEqual({ session, conversation }, target)
                const turns = self.writable<Turn[]>([])
                const current = self.writable<Turn | null>(null)
                return {
                  turns: () => self.derive([turns], ([value]) => value),
                  current: () => self.derive([current], ([value]) => value),
                  ask: async (question, ctx) => {
                    questions.push(question)
                    if (questions.length === 1) {
                      turns.set([{ id: "one", question, answer: "First reply" }])
                    } else {
                      current.set({ id: "two", question, answer: "Partial reply" })
                      await new Promise<void>((resolve) =>
                        ctx.abortSignal?.addEventListener("abort", () => resolve(), { once: true }),
                      )
                      stopped = true
                      current.set(null)
                    }
                    return null
                  },
                }
              },
              { admit: () => constant(allow({ granted: ["send"] })) },
            )
          },
        },
      ],
    },
    context,
  )
  t.after(() => page.close(context))
  page.render(<Session />)
  const { screen, user } = page
  await user.keyboard("{Control>}k{/Control}")
  await user.click(await screen.findByText("Side Chat: Ask a side question"))
  const field = await screen.findByRole("textbox", { name: "Ask a side question…" })
  assert.ok(screen.getByRole("log", { name: "Side Chat" }))
  assert.deepEqual(questions, [])
  await user.click(field)
  insertText(field, "Explain?")
  await user.keyboard("{Enter}")
  await screen.findByText("First reply")
  await user.click(field)
  insertText(field, "Why?")
  await user.click(screen.getByRole("button", { name: "Send to Side Chat" }))
  await screen.findByText("Partial reply")
  await user.click(screen.getByRole("button", { name: "Stop Side Chat" }))
  await waitFor(() => assert.equal(stopped, true))
  await screen.findByRole("button", { name: "Send to Side Chat" })
  assert.deepEqual(questions, ["Explain?", "Why?"])
  assert.equal(field.textContent, "Why?")
  assert.equal(screen.queryByText("Partial reply"), null)
  assert.ok(screen.getByText("First reply"))
  assert.equal(screen.getByDisplayValue("Stay here").getAttribute("aria-label"), "Main draft")
})
