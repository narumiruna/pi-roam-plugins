import assert from "node:assert/strict"
import { type TestContext, test } from "node:test"
import {
  BACKGROUND_CONTEXT as context,
  defineFacet,
  Translations,
} from "@earendil-works/pi-roam/v1"
import { pageStandIns } from "@earendil-works/pi-roam/v1/testing/page"
import { DetailView } from "../src/detail.tsx"
import { messages } from "../src/messages.ts"
import type { Detail, Job, Link, Log, LogQuery, Result } from "../src/own.ts"

const repo = "studio/atlas"
const issue: Detail = {
  kind: "issue",
  id: 128,
  number: 128,
  title: "重新整理後離線草稿消失",
  status: "open",
  author: "Mina",
  updated: "2026-01-01T00:00:00Z",
  links: [],
}
const browser: Job = {
  id: 209,
  name: "Browser tests",
  status: "failure",
  steps: [
    { name: "Install Chromium", status: "success" },
    { name: "Run Playwright tests", status: "failure" },
  ],
}
const run: Detail = {
  kind: "run",
  id: 24000000550,
  number: 581,
  attempt: 2,
  title: "CI · fix/draft",
  status: "failure",
  updated: "",
  links: [],
  jobs: [browser],
}

const facet = defineFacet((_host, self) => self.contribute(Translations, messages.translations))

async function show(
  t: TestContext,
  detail: Detail,
  options: {
    language?: string
    read?: (query: LogQuery, signal: AbortSignal) => Promise<Result<Log>>
  } = {},
) {
  const page = await pageStandIns(
    { language: options.language, facets: [{ name: "narumiruna.github", facet }] },
    context,
  )
  t.after(() => page.close(context))
  const calls: LogQuery[] = []
  const excerpts: string[] = []
  const opened: Link[] = []
  page.render(
    <DetailView
      repo={repo}
      detail={detail}
      loadLog={async (query, signal) => {
        calls.push(query)
        return options.read?.(query, signal) ?? { error: "unavailable" }
      }}
      onOpen={(target) => opened.push(target)}
      onExcerpt={(text) => excerpts.push(text)}
    />,
  )
  const title = await page.screen.findByRole("heading", { level: 3, name: detail.title })
  assert.equal(title.tabIndex, -1)
  return { page, screen: page.screen, user: page.user, calls, excerpts, opened }
}

test("Issue: renders Markdown without loading images or executing HTML, and keeps linked navigation", async (t) => {
  const pr: Link = { kind: "pr", title: "恢復草稿", id: 142, number: 142 }
  const body = `## 重現方式

<img src="https://images.invalid/photo" alt="截圖" onerror="ignored()"> [remote](https://example.invalid)`
  const comment = `<script>ignored()</script>

[unsafe](javascript:ignored) ![chart](https://images.invalid/chart)
<a href="javascript:ignored" onclick="ignored()">invalid</a>`
  const { screen, user, opened, calls } = await show(
    t,
    {
      ...issue,
      body,
      labels: ["bug"],
      assignees: ["Kai"],
      links: [pr],
      comments: [
        { author: "Mina", body: comment },
        {
          author: "Mina",
          body: "> [!TIP]\n> [![](https://images.invalid/status)](https://example.invalid/status)",
        },
      ],
    },
    { language: "zh-Hant" },
  )
  assert.ok(screen.getByText("開啟中"))
  assert.ok(screen.getByText("bug"))
  assert.ok(screen.getByText("指派給 Kai"))
  assert.ok(screen.getByText("討論 · 2"))
  assert.ok(screen.getByRole("heading", { name: "重現方式" }))
  assert.ok(screen.getByText("提示"))
  assert.equal(
    screen.getByRole("link", { name: "https://images.invalid/status" }).getAttribute("href"),
    "https://example.invalid/status",
  )
  const remote = screen.getByRole("link", { name: "remote" })
  assert.equal(remote.getAttribute("href"), "https://example.invalid")
  assert.equal(remote.getAttribute("target"), "_blank")
  assert.deepEqual(remote.getAttribute("rel")?.split(" ").sort(), ["noopener", "noreferrer"])
  assert.equal(
    screen.getByRole("link", { name: "截圖" }).getAttribute("href"),
    "https://images.invalid/photo",
  )
  assert.equal(
    screen.getByRole("link", { name: "chart" }).getAttribute("href"),
    "https://images.invalid/chart",
  )
  const article = screen.getByRole("article")
  // Compare counts so a failed assertion doesn't make Node inspect a DOM node's React tree.
  assert.equal(article.querySelectorAll("img,script,[onclick],[onerror]").length, 0)
  assert.equal(screen.queryAllByRole("link", { name: "unsafe" }).length, 0)
  assert.equal(screen.queryAllByRole("link", { name: "invalid" }).length, 0)
  const source = screen.getByRole("link", { name: "Issue #128" })
  assert.equal(source.getAttribute("href"), "https://github.com/studio/atlas/issues/128")
  assert.equal(source.getAttribute("rel"), "noopener noreferrer")
  const linked = screen.getByRole("button", { name: "關聯 PR #142 恢復草稿" })
  assert.equal(linked.dataset.target, "pr:142")
  await user.click(linked)
  assert.deepEqual(opened, [pr])
  assert.deepEqual(calls, [])
})

test("Discussion: renders a bot alert with read-only tasks and expandable configuration, not its metadata", async (t) => {
  const body = `<!-- generated:v1 -->
> [!IMPORTANT]
> - [ ] <!-- {"checkboxId":"internal"} --> Trigger review
>
> Reviews are manual.
>
> <details>
> <summary><strong><picture><source srcset="https://images.invalid/dark.svg"><img src="https://images.invalid/icon.svg" alt=""></picture> Run configuration</strong></summary>
> <dl><dd>
>
> - **Source mode**: Auto
> - Run ID: \`1234\`
>
> </dd></dl>
> </details>

- [x] Done
<!-- private
state -->`
  const { screen, user } = await show(t, {
    ...issue,
    kind: "pr",
    comments: [{ author: "review-bot", body }],
  })
  const article = screen.getByRole("article")
  assert.doesNotMatch(
    article.textContent,
    /generated:v1|checkboxId|private|images.invalid|\[!IMPORTANT\]/,
  )
  assert.equal(article.querySelectorAll("img,picture,source").length, 0)
  assert.ok(screen.getByText("Important"))
  const task = screen.getByRole("checkbox", { name: "Trigger review", checked: false })
  assert.ok(task.matches(":disabled"))
  assert.ok(screen.getByRole("checkbox", { name: "Done", checked: true }).matches(":disabled"))
  const summary = screen.getByText("Run configuration")
  const section = summary.closest("details")
  assert.ok(section)
  assert.equal(section.open, false)
  await user.click(summary)
  assert.equal(section.open, true)
  assert.equal(section.querySelector("li strong")?.textContent, "Source mode")
  assert.equal(section.querySelector("li code")?.textContent, "1234")
  await user.click(summary)
  assert.equal(section.open, false)
})

test("Reviews: keeps literal markup inside inline and fenced code, and supports nested details and tables", async (t) => {
  const { screen, user } = await show(t, {
    ...issue,
    kind: "pr",
    reviews: [
      { author: "Jo", state: "approved", body: "" },
      {
        author: "Kai",
        state: "commented",
        body: `> [!NOTE]
> See \`<!-- example -->\`.

\`\`\`html
<!-- keep this -->
<details>literal</details>
\`\`\`

<details open><summary>Review summary</summary>

| Commit | Status |
| --- | --- |
| abc | Passed |

</details>`,
      },
    ],
  })
  await user.click(screen.getByText("Reviews · 2"))
  assert.ok(screen.getByText("Jo · Approved"))
  assert.ok(screen.getByText("Note"))
  assert.ok(screen.getByText("<!-- example -->", { selector: "code" }))
  const article = screen.getByRole("article")
  assert.match(article.textContent, /<!-- keep this -->/)
  assert.match(article.textContent, /<details>literal<\/details>/)
  assert.equal(article.querySelectorAll("details details").length, 1)
  assert.equal(screen.getByText("Review summary").closest("details")?.open, true)
  assert.ok(screen.getByRole("cell", { name: "Passed" }))
})

test("PR: shows branches, reviews, checks, partial files, and the GitHub diff without making up a run number", async (t) => {
  const { screen, user } = await show(t, {
    ...issue,
    kind: "pr",
    id: 142,
    number: 142,
    title: "Restore drafts",
    branch: "fix/draft",
    base: "main",
    body: "Closes #128.",
    reviews: [{ author: "Jo", body: "Please check the browser tests.", state: "commented" }],
    reviewDecision: "approved",
    checks: [
      { name: "Browser", status: "failure" },
      { name: "Docs", status: "in_progress" },
    ],
    files: ["src/editor.ts", "tests/draft.spec.ts"],
    changedFiles: 3,
    truncated: true,
    links: [{ kind: "run", id: run.id, title: "CI" }],
  })
  assert.ok(screen.getByText(/fix\/draft → main/))
  assert.ok(screen.getByText("Approved"))
  assert.ok(screen.getByText("Jo · Commented"))
  assert.match(screen.getByRole("article").textContent, /Please check the browser tests\./)
  assert.ok(screen.getByText(/Some details were omitted/))
  const linked = screen.getByRole("button", { name: "Linked Run CI" })
  assert.equal(linked.dataset.target, `run:${run.id}`)
  await user.click(screen.getByText(/Checks · 2/))
  assert.ok(screen.getByText("Browser"))
  assert.ok(screen.getByText("Failure"))
  assert.ok(screen.getByText("In progress"))
  await user.click(screen.getByText("Changed files · 2 of 3"))
  assert.ok(screen.getByText("src/editor.ts"))
  const diff = screen.getByRole("link", { name: "View full diff on GitHub" })
  assert.equal(diff.getAttribute("href"), "https://github.com/studio/atlas/pull/142/files")
})

test("Run: opens the first failure for the precise attempt; fetches other logs only on expansion", async (t) => {
  const text = 'FAIL draft.spec.ts:42\nExpected: "Hello"\nReceived: ""'
  const lint: Job = {
    id: 205,
    name: "Lint",
    status: "success",
    steps: [{ name: "Run Biome", status: "success" }],
  }
  const timeout: Job = { id: 211, name: "Integration", status: "timed_out", steps: [] }
  const { screen, user, calls, excerpts } = await show(
    t,
    { ...run, jobs: [lint, browser, timeout] },
    {
      read: async ({ job, failed }) => {
        if (job === browser.id && failed) return { text, truncated: true }
        return { text: job === timeout.id ? "UNKNOWN STEP" : `Log for ${job}`, truncated: false }
      },
    },
  )
  const source = screen.getByRole("link", { name: "Run #581" })
  assert.equal(
    source.getAttribute("href"),
    `https://github.com/${repo}/actions/runs/${run.id}/attempts/2`,
  )
  assert.equal((await screen.findByText(/draft.spec.ts:42/)).textContent, text)
  assert.ok(screen.getByText("Run Playwright tests"))
  assert.ok(screen.getByText("Log truncated."))
  assert.ok(screen.getByText("2 of 3 jobs failed."))
  const jobs = screen.getByText("All jobs · 3")
  assert.equal(jobs.closest("details")?.open, false)
  const query = { repo, run: run.id, attempt: 2, job: browser.id, failed: true }
  assert.deepEqual(calls, [query])
  await user.click(jobs)
  assert.deepEqual(calls, [query])
  await user.click(screen.getByText("Integration", { selector: "summary" }))
  await screen.findByText("UNKNOWN STEP")
  assert.ok(screen.getByText("No step information available."))
  await user.click(screen.getByText("Lint", { selector: "summary" }))
  await screen.findByText(`Log for ${lint.id}`)
  assert.ok(screen.getByText("Run Biome"))
  const row = screen.getByText("Browser tests", { selector: "summary" })
  await user.click(row)
  await screen.findByText(`Log for ${browser.id}`)
  assert.ok(screen.getByText("Install Chromium"))
  await user.click(row)
  await user.click(row)
  assert.deepEqual(calls, [
    query,
    { ...query, job: timeout.id },
    { ...query, job: lint.id, failed: false },
    { ...query, failed: false },
  ])
  assert.deepEqual(excerpts, [`Browser tests › Run Playwright tests\n${text}`])
})

test("Run: keeps failure metadata visible on unavailable or empty logs and retries without leaking raw errors", async (t) => {
  let attempt = 0
  const { screen, user, calls, excerpts } = await show(t, run, {
    read: async () => {
      attempt++
      if (attempt === 1) return { error: "unavailable" }
      if (attempt === 2) throw new Error("raw CLI error")
      return { text: "  ", truncated: false }
    },
  })
  const retry = () => screen.findByRole("button", { name: "Try again" })
  await user.click(await retry())
  await retry()
  assert.ok(screen.getByText("Run Playwright tests"))
  assert.equal(screen.queryAllByText(/raw CLI error/).length, 0)
  await user.click(await retry())
  await screen.findByText("No log output available.")
  assert.equal(calls.length, 3)
  assert.deepEqual(excerpts, [])
})

test("Run: no jobs or links does not imply success or trigger a speculative log request", async (t) => {
  const { screen, calls } = await show(
    t,
    { ...run, jobs: [], status: "cancelled", attempt: undefined },
    { language: "zh-Hant" },
  )
  assert.ok(screen.getByText("已取消"))
  assert.ok(screen.getByText("沒有可用的工作資訊。"))
  assert.ok(screen.getByText("找不到已連結的項目。"))
  assert.deepEqual(calls, [])
})

test("Run: pending and completed jobs stay collapsed without inferring a failed step", async (t) => {
  const { screen, user, calls, excerpts } = await show(
    t,
    {
      ...run,
      status: "in_progress",
      jobs: [
        { id: 1, name: "Build", status: "success", steps: [] },
        { id: 2, name: "Lint", status: "queued", steps: [] },
        { id: 3, name: "Deploy", status: "cancelled", steps: [] },
      ],
    },
    { read: async () => ({ text: "Build complete", truncated: false }) },
  )
  assert.ok(screen.getByText("In progress"))
  assert.ok(screen.getByText("Queued"))
  assert.ok(screen.getByText("Cancelled"))
  assert.equal(screen.queryAllByText("Failed job log").length, 0)
  const build = screen.getByText("Build", { selector: "summary" })
  assert.equal(build.closest("details")?.open, false)
  assert.deepEqual(calls, [])
  await user.click(build)
  await screen.findByText("Build complete")
  assert.deepEqual(calls, [{ repo, run: run.id, attempt: 2, job: 1, failed: false }])
  assert.deepEqual(excerpts, [])
})

test("Run: unmount cancels the active log and ignores its late excerpt", async (t) => {
  const request = Promise.withResolvers<AbortSignal>()
  const pending = Promise.withResolvers<Log>()
  const { page, screen, excerpts } = await show(t, run, {
    read: (_query, signal) => {
      request.resolve(signal)
      return pending.promise
    },
  })
  const signal = await request.promise
  assert.ok(screen.getByText("Loading logs…"))
  page.render(<p>Another repository</p>)
  await screen.findByText("Another repository")
  assert.equal(signal.aborted, true)
  pending.resolve({ text: "Old log", truncated: false })
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(excerpts, [])
  assert.equal(screen.queryAllByText("Old log").length, 0)
})
