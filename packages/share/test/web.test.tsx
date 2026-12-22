import assert from "node:assert/strict"
import { type TestContext, test } from "node:test"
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
import { type Message, Share } from "../src/own.ts"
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

const items: Message[] = [
  { id: "1", role: "user", text: "Private text" },
  { id: "2", role: "assistant", text: "Hello there" },
  { id: "2.1", role: "toolCall", text: 'read { "path": ".env" }' },
  { id: "3", role: "output", text: "read: first result" },
  { id: "4", role: "user", text: "Next question" },
  { id: "5.0", role: "toolCall", text: "bash {}" },
  { id: "6", role: "output", text: "bash: next result" },
  { id: "7", role: "assistant", text: "Last reply" },
]

async function openPicker(t: TestContext) {
  const sent: Message[][] = []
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
  const button = (name: string | RegExp) => screen.getByRole("button", { name })
  const click = (name: string | RegExp) => user.click(button(name))
  const preview = (n: number) => button(`Preview ${n} / ${items.length}`)
  return { user, screen, sent, button, click, preview }
}

test("Ctrl+K opens a selection, with a separate reader review before publishing", async (t) => {
  const { user, screen, sent, button, click, preview } = await openPicker(t)
  const firstMessage = screen.getByText("Private text")
  for (const action of [preview(4), button("Refresh preview"), button("Output 0")]) {
    assert.ok(action.compareDocumentPosition(firstMessage) & Node.DOCUMENT_POSITION_FOLLOWING)
  }
  assert.equal(screen.queryByText("read: first result"), null)
  assert.equal(screen.queryByRole("button", { name: /Share selected/ }), null)
  await click("Deselect all")
  assert.ok(preview(0).hasAttribute("disabled"))
  await click("Pi 0")
  await user.click(preview(2))
  assert.deepEqual(sent, [])
  assert.ok(screen.getByText("User 0 · Pi 2 · Tool call 0 · Output 0"))
  assert.ok(button("Restore missing questions (2)"))
  assert.equal(screen.queryByText("Private text"), null)
  await user.click(screen.getAllByText("Remove")[1])
  const submit = button("Share selected (1)")
  assert.ok(
    submit.compareDocumentPosition(screen.getByText("Hello there")) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  )
  await user.click(submit)
  await screen.findByText("https://viewer.example/conversation#abc123")
  assert.deepEqual(sent, [[items[1]]])
  assert.ok(screen.getByText("Copy link"))
  assert.equal(
    screen.getByText("View Gist").getAttribute("href"),
    "https://gist.github.com/demo/abc123",
  )
  await click("Refresh preview")
  await screen.findByText("Private text")
  await click("Deselect all")
  await click("Output 0")
  await user.click(preview(2))
  assert.equal(screen.queryByText("bash {}"), null)
  assert.ok(screen.getByText("read: first result"))
  await click("Share selected (2)")
  await screen.findByText("https://radius.example/preview")
  assert.deepEqual(sent[1], [items[3], items[6]])
  assert.equal(screen.queryByText("View Gist"), null)
})

test("independent tags, whole turns, three states and undo/redo never silently select tools", async (t) => {
  const { user, screen, sent, button, click, preview } = await openPicker(t)
  await click("Output 0")
  await click("User 2")
  assert.ok(preview(4))
  assert.equal(button("Pi 2").getAttribute("aria-pressed"), "true")
  assert.equal(button("Tool call 0").getAttribute("aria-pressed"), "false")
  await click("Restore missing questions (2)")
  await user.click(screen.getByRole("checkbox", { name: /Turn 1/ }))
  assert.equal(button("User 1").getAttribute("aria-pressed"), "mixed")
  assert.equal(button("Pi 1").getAttribute("aria-pressed"), "mixed")
  assert.ok(button("Output 2"))
  await click("Pi 1")
  assert.ok(preview(5))
  await user.keyboard("{Control>}z{/Control}")
  assert.ok(preview(4))
  await user.keyboard("{Control>}{Shift>}z{/Shift}{/Control}")
  assert.ok(preview(5))
  await click("Complete turn")
  await user.click(screen.getAllByRole("checkbox", { name: "Pi" })[0])
  assert.equal(button("Pi 1").getAttribute("aria-pressed"), "mixed")
  await click("Hide types")
  assert.equal(screen.queryByRole("button", { name: "Pi 1" }), null)
  await click("Show types")
  await user.selectOptions(screen.getByRole("combobox", { name: "Pick turns" }), "Last turn")
  assert.ok(preview(2))
  assert.equal(screen.queryByText("Private text"), null)
  assert.ok(screen.getByText("Next question"))
  assert.ok(button("Output 0"))
  await click("Reset")
  assert.ok(preview(4))
  assert.deepEqual(sent, [])
})

test("search and view changes do not edit the selection; result actions and global actions have distinct scopes", async (t) => {
  const { user, screen, sent, button, click, preview } = await openPicker(t)
  await click("All 8")
  await user.keyboard("/")
  const input = screen.getByRole("searchbox")
  assert.equal(document.activeElement, input)
  await user.type(input, "READ output")
  assert.ok(screen.getByText("Matches: 1 · Selected outside results: 4"))
  assert.ok(preview(4))
  await click("Select matches")
  assert.ok(preview(5))
  await click("Deselect matches")
  assert.ok(preview(4))
  await click("Only matches")
  assert.ok(preview(1))
  await click("Select all")
  assert.ok(preview(8))
  await click("Deselect all")
  assert.ok(preview(0))
  await click(/Undo/)
  assert.ok(preview(8))
  await user.clear(input)
  await user.type(input, "#003")
  assert.ok(screen.getByText("Matches: 1 · Selected outside results: 7"))
  await user.keyboard("{Escape}")
  assert.ok(screen.getByText("Private text"))
  await click("Inspect")
  assert.equal(screen.queryByText("Private text"), null)
  assert.ok(screen.getByText(/\.env/))
  await click("Exclude flagged")
  assert.ok(preview(7))
  await user.click(preview(7))
  assert.equal(screen.queryByText(/\.env/), null)
  await click("Back")
  assert.ok(button("Output 2"))
  assert.deepEqual(sent, [])
})

test("expand individual tools, filter without dropping hidden rows and undo reader removals", async (t) => {
  const { user, screen, sent, button, click, preview } = await openPicker(t)
  await click("All 8")
  await user.click(screen.getAllByText("Tool data 0/2")[0])
  await screen.findByText("read: first result")
  await user.click(screen.getByRole("checkbox", { name: "Tool call" }))
  assert.equal(button("Tool call 1").getAttribute("aria-pressed"), "mixed")
  assert.ok(button("Output 0"))
  await user.type(screen.getByRole("searchbox"), "#4")
  await click("Selected 5")
  assert.ok(screen.getByText("No messages in this view."))
  await user.click(preview(5))
  assert.ok(screen.getByText("Private text"))
  assert.ok(screen.getByText(/\.env/))
  assert.equal(screen.queryByText("read: first result"), null)
  await click("Exclude flagged")
  assert.ok(button("Share selected (4)"))
  await click(/Undo/)
  assert.ok(button("Share selected (5)"))
  await click("Back")
  await click("Clear search")
  assert.ok(button("Tool call 1"))
  assert.deepEqual(sent, [])
})
