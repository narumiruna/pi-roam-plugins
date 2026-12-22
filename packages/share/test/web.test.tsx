import assert from "node:assert/strict"
import { test } from "node:test"
import { allow, constant, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1"
import { ids, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing"
import { pageStandIns } from "@earendil-works/pi-roam/v1/testing/page"
import { useRegistry } from "@earendil-works/pi-roam/v1/web"
import {
  SessionCommands,
  SessionParts,
  SessionSideProvider,
} from "@earendil-works/pi-roam/v1/web/transcript"
import { useState } from "react"
import { type Message, Share } from "../own.ts"
import shareWeb from "../web.tsx"

const target = { session: ids.session("s1"), conversation: ROOT_CONVERSATION }

function Session() {
  const [opened, setOpened] = useState("")
  const part = useRegistry(SessionParts)?.find((p) => p.part === opened)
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
      {part?.slot === "side" && <part.component {...target} piece={[]} onPiece={() => {}} />}
    </SessionSideProvider>
  )
}

test("Ctrl+K opens a preview; only the checked messages are published after confirmation", async (t) => {
  const sent: Message[][] = []
  const items: Message[] = [
    { id: 1, role: "user", text: "Private text" },
    { id: 2, role: "assistant", text: "Hello there" },
    { id: 3, role: "tools", text: "Potentially sensitive tool output" },
  ]
  const page = await pageStandIns(
    {
      as: { person: ids.person("owner"), name: "Owner", owner: true },
      builtIns: ["commands", "things", "transcript", "mentions", "preferences"],
      facets: [{ name: "narumiruna.share", facet: shareWeb }],
      serve: [
        {
          serve(host) {
            host.serve(
              Share,
              ({ session, conversation }) => ({
                preview: async () => {
                  assert.deepEqual({ session, conversation }, target)
                  return items
                },
                publish: async (messages) => {
                  sent.push(messages)
                  return sent.length === 1
                    ? {
                        url: "https://viewer.example/conversation#abc123",
                        gist: "https://gist.github.com/demo/abc123",
                      }
                    : { url: "https://radius.example/preview" }
                },
              }),
              { admit: () => constant(allow({})) },
            )
          },
        },
      ],
    },
    context,
  )
  t.after(() => page.close(context))
  page.render(<Session />)
  const { user, screen } = page
  await user.keyboard("{Control>}k{/Control}")
  await user.click(await screen.findByText("Share conversation…"))
  await screen.findByText("Private text")
  assert.deepEqual(sent, [])
  await user.click(screen.getByRole("checkbox", { name: "User" }))
  const reply = screen.getByRole("checkbox", { name: "Pi" })
  await user.click(reply)
  const submit = screen.getByRole("button", { name: /Share selected/ })
  await user.click(submit)
  assert.deepEqual(sent, [])
  await user.click(reply)
  await user.click(submit)
  await screen.findByText("https://viewer.example/conversation#abc123")
  assert.deepEqual(sent, [[items[1]]])
  assert.ok(screen.getByText("Copy link"))
  assert.equal(
    screen.getByText("View Gist").getAttribute("href"),
    "https://gist.github.com/demo/abc123",
  )
  await user.click(screen.getByText("Refresh preview"))
  await screen.findByText("Private text")
  assert.equal(sent.length, 1)
  await user.click(screen.getByText("Review tool data"))
  assert.ok(screen.getByText("Potentially sensitive tool output"))
  await user.click(screen.getByRole("checkbox", { name: "Tool calls and output" }))
  await user.click(screen.getByRole("button", { name: /Share selected/ }))
  await screen.findByText("https://radius.example/preview")
  assert.deepEqual(sent[1], items)
  assert.equal(screen.queryByText("View Gist"), null)
})
