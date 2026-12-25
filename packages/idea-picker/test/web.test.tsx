import assert from "node:assert/strict"
import { type TestContext, test } from "node:test"
import { allow, constant, BACKGROUND_CONTEXT as context, invalid } from "@earendil-works/pi-roam/v1"
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions"
import { ids } from "@earendil-works/pi-roam/v1/testing"
import { pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page"
import { type Access, PageView, usePageView } from "@earendil-works/pi-roam/v1/web"
import { waitFor } from "@testing-library/dom"
import { ideaPickerPlugin } from "../plugin.ts"
import { PickerKind, PickerView } from "../src/contract.ts"
import type { Group } from "../src/model.ts"
import web from "../web.tsx"

const picker = ids.thing("choices", PickerKind)
const session = ids.session("source")
const conversation = ids.conversation("7")
const initial: Group[] = [
  {
    id: "X",
    name: "Direction",
    question: "What next?",
    mode: "single",
    round: 1,
    options: [
      { id: "X1", name: "Bookmark", score: 93, benefit: "Jump back", tradeoff: "Organize" },
      { id: "X2", name: "Search", score: 86, benefit: "Find anything", tradeoff: "Noise" },
    ],
  },
  {
    id: "Y",
    name: "Actions",
    question: "Which actions?",
    mode: "multiple",
    round: 1,
    options: [
      { id: "Y1", name: "Keys", score: 91, benefit: "Fast", tradeoff: "Learn" },
      { id: "Y2", name: "Tags", score: 88, benefit: "Organize", tradeoff: "Manage" },
    ],
  },
]

function Page() {
  return <PageView current page={usePageView()} />
}

type Send = Parameters<Access<typeof AgentConversation, "send">["submit"]>[0]
async function open(t: TestContext, mode?: "noSend" | "moved" | "retry", language = "en") {
  const workspace = mode === "moved" ? ids.workspace("elsewhere") : session
  const groups = standInValue(initial)
  const sent: Send[] = []
  const unused = async () => assert.fail("unexpected method")
  const granted: ("read" | "send")[] = mode === "noSend" ? ["read"] : ["read", "send"]
  const page = await pageStandIns(
    {
      language,
      tree: {
        workspace,
        kind: ids.kind("pi.things.pi"),
        name: "Root",
        things: [{ thing: picker, kind: PickerKind.name, name: "Choices", ticks: ["read"] }],
      },
      serve: [
        standIn(PickerKind, ({ self }) => ({
          groups: () => groups.watch(self),
          session: () => constant(session),
          conversation: () => constant(conversation),
          replace: unused,
        })),
        {
          session,
          serve(host) {
            host.serve(
              AgentConversation,
              (target) => {
                assert.deepEqual(target, { session, conversation })
                return {
                  view: () => constant(null),
                  returned: () => constant([]),
                  entries: unused,
                  image: unused,
                  withdraw: unused,
                  take: unused,
                  abort: unused,
                  compact: unused,
                  cancelCompaction: unused,
                  submit: async (args) => {
                    sent.push(args)
                    if (mode === "retry" && sent.length === 1) throw invalid("args", "try again")
                    return null
                  },
                }
              },
              {
                admit: () => constant(allow({ granted })),
              },
            )
          },
        },
      ],
      builtIns: ["things", "transcript", "mentions", "preferences"],
      facets: [{ name: ideaPickerPlugin.name, facet: web }],
      address: `/w/${workspace}/t/${picker}?view=${PickerView}`,
    },
    context,
  )
  t.after(() => page.close(context))
  page.render(<Page />)
  const { user, screen } = page
  await screen.findByText("What next?")
  const click = (role: string, name: string) => user.click(screen.getByRole(role, { name }))
  const button = (name: string) => click("button", name)
  return { page, user, screen, groups, sent, click, button }
}

test("keeps independent drafts and submits only the reviewed message to the source, retrying once with the same request id", async (t) => {
  const { user, screen, sent, click, button } = await open(t, "retry")
  assert.equal(screen.getAllByRole("radio", { checked: false }).length, 2)
  assert.ok(screen.getByRole("button", { name: "Review" }).hasAttribute("disabled"))
  assert.ok(screen.getByText("Recommended"))
  await click("radio", "X1 Bookmark")
  await click("radio", "X2 Search")
  assert.ok(screen.getByText("X2 · Search"))
  await click("tab", "Actions")
  await click("checkbox", "Y1 Keys")
  await click("checkbox", "Y2 Tags")
  assert.equal(screen.getAllByRole("checkbox", { checked: true }).length, 2)
  await button("Decide later")
  assert.equal(screen.getAllByRole("checkbox", { checked: false }).length, 2)
  await button("New ideas")
  await user.type(screen.getByRole("textbox"), "More portable")
  await click("tab", "Direction")
  assert.ok(screen.getByRole("radio", { checked: true, name: "X2 Search" }))
  await button("Review")
  const text = screen.getByText(/More portable/).textContent
  assert.match(text ?? "", /X2/)
  assert.match(text ?? "", /Regenerate/)
  assert.match(text ?? "", /not authorization/)
  await button("Back")
  assert.equal(sent.length, 0)
  await button("Review")
  await waitFor(() =>
    assert.ok(!screen.getByRole("button", { name: "Confirm and send" }).hasAttribute("disabled")),
  )
  await button("Confirm and send")
  await waitFor(() => assert.ok(document.querySelector("[data-error-line]")))
  await button("Confirm and send")
  await screen.findByText("Sent to the original conversation.")
  assert.equal(sent.length, 2)
  assert.ok(sent[0].requestId)
  assert.deepEqual(sent[0], {
    parts: [text],
    whenBusy: "followUp",
    to: "agent",
    requestId: sent[0].requestId,
  })
  assert.deepEqual(sent[1], sent[0])
  assert.ok(!screen.queryByRole("button", { name: "Confirm and send" }))
})

test("reopening restores the draft, never a pending confirmation", async (t) => {
  const { page, screen, sent, click, button } = await open(t)
  await click("radio", "X1 Bookmark")
  await button("Review")
  page.render(<Page key="reopened" />)
  await screen.findByRole("radio", { checked: true, name: "X1 Bookmark" })
  assert.ok(!screen.queryByRole("button", { name: "Confirm and send" }))
  assert.equal(sent.length, 0)
})

test("a new round invalidates the review and resets only its own group", async (t) => {
  const { screen, sent, groups, click, button } = await open(t)
  await click("radio", "X1 Bookmark")
  await click("tab", "Actions")
  await click("checkbox", "Y2 Tags")
  await button("Review")
  groups.set([initial[0], { ...initial[1], round: 2 }])
  await screen.findByText(/Review them again/)
  assert.ok(!screen.queryByRole("button", { name: "Confirm and send" }))
  assert.equal(screen.getAllByRole("checkbox", { checked: false }).length, 2)
  await click("tab", "Direction")
  assert.ok(screen.getByRole("radio", { name: "X1 Bookmark", checked: true }))
  await button("Review")
  assert.ok(screen.getByText(/Undecided/))
  assert.equal(sent.length, 0)
})

for (const mode of ["noSend", "moved"] as const) {
  test(`reviews in Traditional Chinese but cannot send: ${mode}`, async (t) => {
    const { screen, sent, click, button } = await open(t, mode, "zh-Hant")
    assert.ok(screen.getByText("推薦"))
    await click("radio", "X1 Bookmark")
    await button("查看摘要")
    await screen.findByText(/目前無法/)
    assert.ok(screen.getByText(/已選 X1/))
    assert.ok(screen.getByRole("button", { name: "確認送出" }).hasAttribute("disabled"))
    assert.equal(sent.length, 0)
  })
}
