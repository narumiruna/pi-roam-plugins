import assert from "node:assert/strict"
import { type TestContext, test } from "node:test"
import { allow, constant, BACKGROUND_CONTEXT as context, Pi } from "@earendil-works/pi-roam/v1"
import { Machine } from "@earendil-works/pi-roam/v1/environments"
import type { Location } from "@earendil-works/pi-roam/v1/harness"
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions"
import { ids, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing"
import {
  insertText,
  pageStandIns,
  standIn,
  standInValue,
} from "@earendil-works/pi-roam/v1/testing/page"
import { useRegistry } from "@earendil-works/pi-roam/v1/web"
import {
  Composer,
  SessionCommands,
  SessionParts,
  SessionSideProvider,
} from "@earendil-works/pi-roam/v1/web/transcript"
import { fireEvent, waitFor, within } from "@testing-library/dom"
import { useState } from "react"
import { type Detail, GitHub, type Row } from "../src/own.ts"
import { type Client, Pane } from "../src/pane.tsx"
import web from "../web.tsx"

const session = ids.session("chat")
const target = { session, conversation: ROOT_CONVERSATION }
const repo = "studio/atlas"
const issue: Row = {
  kind: "issue",
  id: 128,
  number: 128,
  title: "離線草稿消失",
  status: "open",
  author: "Mina",
  updated: "2026-11-08T09:24:00Z",
}
const pr: Row = { ...issue, kind: "pr", id: 142, number: 142, title: "Recover drafts" }
const run: Row = {
  ...issue,
  kind: "run",
  id: 12000000001,
  number: 581,
  title: "CI",
  status: "failure",
  attempt: 2,
}
const details: Detail[] = [
  { ...issue, links: [pr], body: "<script>no</script>" },
  { ...pr, links: [issue, run] },
  {
    ...run,
    links: [pr],
    jobs: [
      {
        id: 982,
        name: "Browser tests",
        status: "failure",
        steps: [{ name: "Run Playwright tests", status: "failure" }],
      },
    ],
  },
]
const client: Client = {
  repositories: async () => ({ repos: [repo] }),
  list: async ({ kind }) => ({ rows: [{ issue, pr, run }[kind]], more: false }),
  detail: async ({ id }) => details.find((d) => d.id === id) ?? { error: "failed" },
  log: async () => ({
    text: 'draft.spec.ts:42\nExpected: "Hello"\nReceived: ""',
    truncated: false,
  }),
}
const pageOptions = {
  as: { person: ids.person("owner"), name: "Owner", owner: true },
  builtIns: ["commands", "things", "transcript", "mentions", "preferences"],
  facets: [{ name: "narumiruna.github", facet: web }],
}

function Session({
  direct = false,
  duplicate = false,
  send,
}: {
  direct?: boolean
  duplicate?: boolean
  send: () => Promise<void>
}) {
  const [opened, setOpened] = useState(direct)
  const [mounted, setMounted] = useState(true)
  const part = useRegistry(SessionParts)?.find(
    (p) => p.slot === "side" && p.part.includes("narumiruna.github"),
  )
  if (part?.slot !== "side") return null
  assert.equal(part.placement, "beside")
  assert.equal(part.opens, "menu")
  return (
    <SessionSideProvider
      value={{
        area: "test",
        open: (token: string | { part: string }) => {
          if (typeof token !== "string" && token.part === part.part) setOpened(true)
        },
      }}
    >
      <SessionCommands {...target} />
      <button type="button" onClick={() => setMounted(false)}>
        Unmount
      </button>
      {mounted && (
        <Composer
          draft="main"
          where={{ workspace: session, ...target }}
          send={send}
          slots={["below"]}
        />
      )}
      <Composer
        draft="other"
        where={{ workspace: session, session, conversation: ids.conversation("2") }}
        send={send}
        slots={["below"]}
      />
      {duplicate && (
        <Composer
          draft="second"
          where={{ workspace: session, ...target }}
          send={send}
          slots={["below"]}
        />
      )}
      {opened && <part.component {...target} piece={[]} onPiece={() => {}} />}
    </SessionSideProvider>
  )
}
async function connected(t: TestContext, owner = true) {
  const empty = constant({ rows: [], moreAfter: false })
  const location = standInValue<Location | null>(null)
  const scan = t.mock.fn(client.repositories)
  const page = await pageStandIns(
    {
      ...pageOptions,
      as: { ...pageOptions.as, owner },
      tree: {
        workspace: ids.workspace("root"),
        kind: Pi.name,
        name: "Global",
        children: [
          {
            workspace: session,
            kind: SessionWorkspace.name,
            name: "Test",
            things: [
              { thing: ids.thing("agent"), kind: AgentKind.name, name: "Pi", ticks: ["read"] },
            ],
          },
        ],
      },
      serve: [
        standIn(AgentKind, ({ answer, self }) => ({
          main: constant(ROOT_CONVERSATION),
          settings: empty,
          location: location.watch(self),
          model: constant(null),
          subagents: empty,
          archivedSubagents: empty,
          conversations: empty,
          setModel: (input, ctx) => answer("model", input, ctx),
          moveLocation: (input, ctx) => answer("location", input, ctx),
          setCompaction: (input, ctx) => answer("compaction", input, ctx),
          setMain: (input, ctx) => answer("main", input, ctx),
          addAgent: (input, ctx) => answer("add", input, ctx),
          setTools: (input, ctx) => answer("tools", input, ctx),
          archiveAgent: (input, ctx) => answer("archive", input, ctx),
        })),
        {
          serve(host) {
            host.serve(
              GitHub,
              (params) => {
                assert.deepEqual(params, target)
                return {
                  repositories: async () => scan(new AbortController().signal),
                  list: async (q) => client.list(q, new AbortController().signal),
                  detail: async (q) => client.detail(q, new AbortController().signal),
                  log: async (q) => client.log(q, new AbortController().signal),
                }
              },
              { admit: () => constant(allow({})) },
            )
          },
        },
      ],
    },
    context,
  )
  t.after(async () => {
    await page.close(context)
    assert.deepEqual(page.errors, [])
  })
  return { page, scan, location }
}

test("command opens the registered side pane; edited reference only goes to the matching composer, never sends", async (t) => {
  const { page } = await connected(t)
  const send = t.mock.fn(async () => {})
  const { screen, user } = page
  page.render(<Session send={send} />)
  await user.keyboard("{Control>}k{/Control}GitHub")
  await user.click(await screen.findByText("GitHub: browse issues, pull requests and Actions"))
  const click = async (name: RegExp | string) =>
    user.click(await screen.findByRole("button", { name }))
  await click(/離線草稿/)
  assert.equal(document.querySelector("article script"), null)
  const [main, other] = screen.getAllByRole("textbox")
  await user.click(main)
  insertText(main, "Existing")
  await click("Preview reference")
  await click("Cancel")
  assert.equal(main.textContent, "Existing")
  await click("Preview reference")
  const field = screen.getByRole("textbox", { name: "Reference text" })
  await user.clear(field)
  await user.type(field, "Reviewed")
  await click("Insert into draft")
  assert.match(main.textContent, /Existing\s*Reviewed$/)
  assert.equal(other.textContent, "")
  await click("Unmount")
  await click("Preview reference")
  await click("Insert into draft")
  await screen.findByText(/Copy the text manually/)
  assert.equal(other.textContent, "")
  assert.equal(send.mock.callCount(), 0)
})

test("non-owner opening the menu entry cannot start discovery", async (t) => {
  const { page, scan } = await connected(t, false)
  page.render(<Session direct send={async () => {}} />)
  await page.screen.findByText("Only Pi owners can browse GitHub.")
  assert.equal(scan.mock.callCount(), 0)
})

async function browse(t: TestContext, mock: Partial<Client> = {}) {
  const page = await pageStandIns(pageOptions, context)
  t.after(async () => {
    await page.close(context)
    assert.deepEqual(page.errors, [])
  })
  page.render(<Pane client={{ ...client, ...mock }} insert={() => false} />)
  const click = async (name: RegExp | string) =>
    page.user.click(await page.screen.findByRole("button", { name }))
  return { ...page, click }
}

test("keeps per-tab filters, follows actual history, restores focus and previews the failed job", async (t) => {
  const log = t.mock.fn(client.log)
  const { screen, user, click } = await browse(t, { log })
  await screen.findByText(issue.title)
  const search = () => screen.getByRole("searchbox") as HTMLInputElement
  await user.type(search(), "草稿")
  await click("Actions")
  await screen.findByText("CI")
  await user.selectOptions(screen.getByLabelText("Filter by status"), "failure")
  await click("Issues")
  assert.equal(search().value, "草稿")
  await user.keyboard("/")
  assert.equal(document.activeElement, search())
  const area = screen.getByRole("button", { name: /離線草稿/ }).parentElement
  assert.ok(area)
  area.scrollTop = 270
  fireEvent.keyDown(search(), { key: "Enter", isComposing: true })
  assert.equal(document.activeElement, search())
  await user.keyboard("{Enter}")
  await click(/Linked PR/)
  await click(/Linked Run/)
  await screen.findByText(/draft.spec.ts:42/)
  assert.deepEqual(
    log.mock.calls.map((c) => c.arguments[0]),
    [{ repo, run: run.id, job: 982, attempt: 2, failed: true }],
  )
  await click("Preview reference")
  assert.match(
    (screen.getByLabelText("Reference text") as HTMLTextAreaElement).value,
    /Browser tests.*Run Playwright tests[\s\S]+Hello/,
  )
  await user.keyboard("{Escape}")
  await click("#128")
  assert.equal(document.activeElement?.getAttribute("data-target"), "pr:142")
  await user.keyboard("{Escape}")
  assert.equal(document.activeElement?.getAttribute("data-target"), "issue:128")
  assert.equal(area.scrollTop, 270)
  assert.equal(search().value, "草稿")
  await click("Actions")
  assert.equal((screen.getByLabelText("Filter by status") as HTMLSelectElement).value, "failure")
  await click(/CI/)
  const nav = screen.getByRole("navigation")
  assert.equal(within(nav).queryByText("#128"), null)
  assert.match(nav.textContent, /581/)
})

test("changing repository cancels requests and ignores late results, including private titles", async (t) => {
  const old = Promise.withResolvers<{ rows: Row[]; more: boolean }>()
  const list = t.mock.fn<Client["list"]>((q, signal) =>
    q.repo === repo ? old.promise : client.list(q, signal),
  )
  const { user, screen } = await browse(t, {
    list,
    repositories: async () => ({ repos: [repo, "studio/docs"] }),
  })
  const picker = await screen.findByRole("combobox", { name: "Repository" })
  await screen.findByText("studio/docs")
  assert.equal(list.mock.callCount(), 0)
  await user.selectOptions(picker, repo)
  await waitFor(() => assert.equal(list.mock.callCount(), 1))
  await user.selectOptions(picker, "studio/docs")
  await screen.findByText(issue.title)
  assert.ok(list.mock.calls[0].arguments[1].aborted)
  old.resolve({ rows: [{ ...issue, title: "Private" }], more: false })
  await user.click(screen.getByRole("searchbox"))
  assert.equal(screen.queryByText("Private"), null)
})

test("manual repo, retry, pagination without duplicate IDs and empty results", async (t) => {
  let first = true
  const { user, screen, click } = await browse(t, {
    repositories: async () => ({ repos: [] }),
    list: async (q) => {
      if (first) {
        first = false
        return { error: "login" }
      }
      return {
        rows:
          q.page === 1 ? [issue] : [issue, { ...issue, id: 129, number: 129, title: "Next issue" }],
        more: q.page === 1,
      }
    },
  })
  const input = await screen.findByRole("textbox", { name: "Enter owner/repository" })
  await user.type(input, "https://github.com/a/b")
  assert.ok(screen.getByRole("button", { name: "Browse" }).hasAttribute("disabled"))
  await user.clear(input)
  await user.type(input, repo)
  await click("Browse")
  await screen.findByText(/gh auth login/)
  await click("Try again")
  await click("Load more")
  await screen.findByText("Next issue")
  assert.equal(screen.getAllByText(issue.title).length, 1)
  await user.type(screen.getByRole("searchbox"), "unmatched")
  await screen.findByText(/No matches/)
  await click("Clear filters")
  assert.ok(screen.getByText("Next issue"))
})

test("menu pane refuses ambiguous composers and drops a pending reference when the location changes", async (t) => {
  const { page, scan, location } = await connected(t)
  const { screen, user } = page
  const send = t.mock.fn(async () => {})
  page.render(<Session direct duplicate send={send} />)
  await user.click(await screen.findByRole("button", { name: /離線草稿/ }))
  await user.click(await screen.findByText("Preview reference"))
  await user.click(screen.getByText("Insert into draft"))
  await screen.findByText(/Copy the text manually/)
  const drafts = screen
    .getAllByRole("textbox")
    .filter((input) => input.isContentEditable || input.hasAttribute("contenteditable"))
  assert.equal(drafts.length, 3)
  assert.ok(drafts.every((draft) => !draft.textContent))
  location.set({ machine: ids.thing("device", Machine), folder: ids.folder("/tmp/next") })
  await screen.findByRole("searchbox")
  assert.equal(scan.mock.callCount(), 2)
  assert.equal(screen.queryByRole("textbox", { name: "Reference text" }), null)
  assert.equal(send.mock.callCount(), 0)
})

test("empty raw issue batch permits loading more and retries the failing page, not page one", async (t) => {
  const pages: number[] = []
  const { screen, click } = await browse(t, {
    list: async ({ page }) => {
      pages.push(page)
      if (page === 1) return { rows: [], more: true }
      if (pages.length === 2) return { error: "rateLimited" }
      if (pages.length === 3) throw new Error("private transport failure")
      return { rows: [issue], more: false }
    },
  })
  await screen.findByText(/No items/)
  await click("Load more")
  await screen.findByText(/rate limit/)
  await click("Try again")
  await screen.findByText(/Check your connection/)
  assert.equal(screen.queryByText(/private transport/), null)
  await click("Try again")
  await screen.findByText(issue.title)
  assert.deepEqual(pages, [1, 2, 2, 2])
})
