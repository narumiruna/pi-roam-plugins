import assert from "node:assert/strict"
import { test } from "node:test"
import { CliError } from "../src/cli.ts"
import { detail, list, log } from "../src/github.ts"

const signal = new AbortController().signal
const repo = "octo/Drafts"
const repository = { nameWithOwner: repo.toLowerCase() }
const api = ["api", "--hostname", "github.com"]
const get = [...api, "--method", "GET"]
const updated = "2026-12-24T12:00:00Z"
const issue = { number: 128, title: "草稿", repository }
const pr = { number: 142, title: "Keep drafts", repository }
const workflow = {
  id: 12345678901,
  run_number: 581,
  run_attempt: 2,
  name: "CI",
  display_title: pr.title,
  head_branch: "draft",
  updated_at: updated,
  status: "completed",
  conclusion: "failure",
}
const job = {
  id: 98765432100,
  run_id: workflow.id,
  run_attempt: workflow.run_attempt,
  name: "Browser tests",
  status: "completed",
  conclusion: "failure",
  steps: [{ name: "Run Playwright tests", status: "completed", conclusion: "failure" }],
}
const logQuery = { repo, run: workflow.id, job: job.id, attempt: 2, failed: true }

function gh(...responses: unknown[]) {
  const calls: string[][] = []
  async function run(args: string[], request: AbortSignal) {
    assert.equal(request, signal)
    calls.push(args)
    assert.ok(responses.length, "unexpected gh invocation")
    const next = responses.shift()
    if (next instanceof Error) throw next
    return typeof next === "string" ? next : JSON.stringify(next)
  }
  return { run, calls }
}

test("paginates raw batches even when all 30 are PRs and sends only unique issue summaries", async () => {
  const fake = gh(Array(30).fill({ ...pr, pull_request: {} }), [
    {
      ...issue,
      body: "private",
      state: "open",
      labels: ["bug", { name: "ui" }],
      user: { login: "octo" },
      updated_at: updated,
    },
    issue,
    { ...pr, pull_request: { url: "private" } },
    null,
    { number: -1 },
  ])
  assert.deepEqual(await list({ repo, kind: "issue", page: 1 }, signal, fake.run), {
    rows: [],
    more: true,
  })
  assert.deepEqual(await list({ repo, kind: "issue", page: 2 }, signal, fake.run), {
    rows: [
      {
        kind: "issue",
        number: 128,
        id: 128,
        title: "草稿",
        author: "octo",
        labels: ["bug", "ui"],
        status: "open",
        updated,
      },
    ],
    more: false,
  })
  assert.deepEqual(
    fake.calls,
    [1, 2].map((page) => [...get, `repos/${repo}/issues?state=all&per_page=30&page=${page}`]),
  )
})

test("separates merged, closed and draft PRs; Actions keep API IDs and attempts, not just run numbers", async () => {
  const fake = gh(
    [
      { ...pr, draft: true, state: "open", head: { ref: "draft" } },
      { number: 143, state: "closed", merged_at: updated },
      { number: 144, state: "closed", draft: true },
    ],
    {
      workflow_runs: [
        workflow,
        workflow,
        { ...workflow, id: workflow.id + 1, status: "in_progress", conclusion: null },
        { run_number: 999 },
      ],
    },
  )
  const prs = await list({ repo, kind: "pr", page: 1 }, signal, fake.run)
  assert.deepEqual(
    prs.rows.map((row) => row.status),
    ["draft", "merged", "closed"],
  )
  assert.equal(prs.rows[0].branch, "draft")
  const runs = await list({ repo, kind: "run", page: 1 }, signal, fake.run)
  assert.equal(runs.rows.length, 2)
  assert.deepEqual(runs.rows[0], {
    kind: "run",
    id: workflow.id,
    number: 581,
    attempt: 2,
    title: "CI · Keep drafts",
    branch: "draft",
    status: "failure",
    updated,
  })
  assert.equal(runs.rows[1].status, "in_progress")
  assert.deepEqual(fake.calls, [
    [...get, `repos/${repo}/pulls?state=all&per_page=30&page=1`],
    [...get, `repos/${repo}/actions/runs?per_page=30&page=1`],
  ])
})

test("#128 includes open and closed PR references, not foreign or unverified links; limits long discussions", async () => {
  const fake = gh({
    data: {
      repository: {
        issue: {
          ...issue,
          state: "OPEN",
          author: { login: "octo" },
          updatedAt: updated,
          body: "See also #99",
          labels: { nodes: [{ name: "bug" }] },
          assignees: { nodes: [{ login: "maintainer" }] },
          comments: { totalCount: 75, nodes: [{ author: null, body: "a".repeat(5000) }] },
          closedByPullRequestsReferences: {
            nodes: [
              pr,
              pr,
              { ...pr, number: 150, repository: { nameWithOwner: "another/Drafts" } },
              { number: 200 },
            ],
          },
        },
      },
    },
  })
  const result = await detail({ repo, kind: "issue", id: 128 }, signal, fake.run)
  const [args] = fake.calls
  assert.deepEqual(args.slice(0, 5), [...api, "graphql", "-f"])
  assert.match(args[5], /^query=query\(/)
  assert.doesNotMatch(args[5], /mutation/)
  assert.match(args[5], /closedByPullRequestsReferences\(first: 30, includeClosedPrs: true\)/)
  assert.deepEqual(args.slice(6), ["-f", "owner=octo", "-f", "name=Drafts", "-F", "number=128"])
  assert.equal(result.status, "open")
  assert.equal(result.body, "See also #99")
  assert.deepEqual(result.labels, ["bug"])
  assert.deepEqual(result.assignees, ["maintainer"])
  assert.deepEqual(result.comments, [{ author: "", body: "a".repeat(4000) }])
  assert.equal(result.truncated, true)
  assert.deepEqual(result.links, [{ kind: "pr", id: 142, number: 142, title: pr.title }])
})

const workflowRun = {
  url: `https://github.com/${repo}/actions/runs/${workflow.id}`,
  runNumber: 581,
  runAttempt: 2,
  workflow: { name: "CI" },
}
const check = {
  name: "Browser tests",
  status: "COMPLETED",
  conclusion: "FAILURE",
  checkSuite: { workflowRun },
}

test("#142 links one #581 for repeated checks, retains external statuses and marks partial files", async () => {
  const fake = gh({
    data: {
      repository: {
        pullRequest: {
          ...pr,
          state: "OPEN",
          isDraft: true,
          headRefName: "draft",
          baseRefName: "main",
          reviewDecision: "CHANGES_REQUESTED",
          reviews: {
            nodes: [{ author: { login: "octo" }, body: "Please test", state: "COMMENTED" }],
          },
          files: { nodes: [{ path: "draft.spec.ts" }] },
          changedFiles: 7,
          closingIssuesReferences: { nodes: [issue] },
          statusCheckRollup: {
            contexts: {
              nodes: [
                check,
                { ...check, name: "Lint", conclusion: "SUCCESS" },
                { context: "External", state: "PENDING" },
              ],
            },
          },
        },
      },
    },
  })
  const result = await detail({ repo, kind: "pr", id: 142 }, signal, fake.run)
  assert.match(fake.calls[0][5], /closingIssuesReferences/)
  assert.match(fake.calls[0][5], /checkSuite \{ workflowRun \{ url runNumber runAttempt/)
  assert.equal(result.branch, "draft")
  assert.equal(result.base, "main")
  assert.equal(result.status, "draft")
  assert.equal(result.reviewDecision, "changes_requested")
  assert.deepEqual(result.reviews, [{ author: "octo", body: "Please test", state: "commented" }])
  assert.deepEqual(result.files, ["draft.spec.ts"])
  assert.equal(result.truncated, true)
  assert.deepEqual(result.checks, [
    { name: "Browser tests", status: "failure" },
    { name: "Lint", status: "success" },
    { name: "External", status: "pending" },
  ])
  assert.deepEqual(result.links, [
    { kind: "issue", id: 128, number: 128, title: issue.title },
    { kind: "run", id: workflow.id, number: 581, attempt: 2, title: "CI" },
  ])
  assert.doesNotMatch(JSON.stringify(result), /https:/)
})

test("no inferred runs from a branch, external check, wrong repository, unsafe ID or inconsistent attempt", async () => {
  const nodes = [
    { name: "external", detailsUrl: workflowRun.url, checkSuite: { workflowRun: null } },
    { context: "legacy", targetUrl: workflowRun.url },
    ...[
      workflowRun.url.replace("github.com", "github.com.example.com"),
      workflowRun.url.replace(repo, "someone/Drafts"),
      workflowRun.url.replace("https:", "http:"),
      `${workflowRun.url}0000000`,
      `${workflowRun.url}/attempts/1`,
      `${workflowRun.url}/job/42`,
    ].map((url) => ({ ...check, checkSuite: { workflowRun: { ...workflowRun, url } } })),
  ]
  const fake = gh({
    data: {
      repository: {
        pullRequest: { ...pr, headRefName: "draft", statusCheckRollup: { contexts: { nodes } } },
      },
    },
  })
  const result = await detail({ repo, kind: "pr", id: 142 }, signal, fake.run)
  assert.equal(result.checks?.length, nodes.length)
  assert.deepEqual(result.links, [])
})

test("#581 loads only the requested attempt; preserves multiple failures and binds pull requests by API URL", async () => {
  const fake = gh(
    {
      ...workflow,
      pull_requests: [
        { number: 142, url: `https://api.github.com/repos/${repo}/pulls/142` },
        { number: 144, url: "https://api.github.com/repos/other/Drafts/pulls/144" },
        { number: 150, head: { ref: "draft" } },
      ],
    },
    {
      total_count: 6,
      jobs: [
        job,
        { ...job, id: 2, name: "Lint", steps: undefined, conclusion: "timed_out" },
        { ...job, id: 3, run_attempt: 1 },
        { ...job, id: 4, run_id: 581 },
      ],
    },
  )
  const result = await detail({ repo, kind: "run", id: workflow.id, attempt: 2 }, signal, fake.run)
  const path = `repos/${repo}/actions/runs/${workflow.id}/attempts/2`
  assert.deepEqual(fake.calls, [
    [...get, path],
    [...get, `${path}/jobs?per_page=100`],
  ])
  assert.equal(result.number, 581)
  assert.deepEqual(result.jobs, [
    {
      id: job.id,
      name: "Browser tests",
      status: "failure",
      steps: [{ name: "Run Playwright tests", status: "failure" }],
    },
    { id: 2, name: "Lint", status: "timed_out", steps: [] },
  ])
  assert.equal(result.truncated, true)
  assert.deepEqual(result.links, [{ kind: "pr", id: 142, number: 142, title: "" }])
})

test("pins a latest lookup before reading jobs; never substitutes another attempt or guesses a reason", async () => {
  for (const state of ["success", "cancelled", "queued"]) {
    const fake = gh(
      {
        ...workflow,
        run_attempt: 3,
        status: state === "queued" ? state : "completed",
        conclusion: state === "queued" ? null : state,
      },
      { jobs: [] },
    )
    const result = await detail({ repo, kind: "run", id: workflow.id }, signal, fake.run)
    assert.equal(result.status, state)
    assert.deepEqual(result.links, [])
    assert.deepEqual(result.jobs, [])
    assert.match(fake.calls[1].at(-1) ?? "", /\/attempts\/3\/jobs/)
  }
  const fake = gh(workflow)
  await assert.rejects(
    detail({ repo, kind: "run", id: workflow.id, attempt: 1 }, signal, fake.run),
    /Invalid GitHub run/,
  )
  assert.equal(fake.calls.length, 1)
  const noAttempt = await detail(
    { repo, kind: "run", id: workflow.id },
    signal,
    gh({ ...workflow, run_attempt: null }).run,
  )
  assert.equal(noAttempt.jobs, undefined)
  assert.equal(noAttempt.truncated, true)
})

test("requests a verified job's failed steps, cleans controls, and bounds the excerpt without attributing UNKNOWN STEP", async () => {
  const output =
    'Browser tests\tRun Playwright tests\tdraft.spec.ts:42\nExpected: "Hello"\nReceived: ""'
  const fake = gh(
    job,
    `\u001b[31m${output.replaceAll("\n", "\r\n")}\u001b[0m\0\u202e`,
    job,
    `${"x".repeat(9000)}\nUNKNOWN STEP\t42`,
  )
  assert.deepEqual(await log(logQuery, signal, fake.run), { text: output, truncated: false })
  const full = await log({ ...logQuery, failed: false }, signal, fake.run)
  assert.equal(full.truncated, true)
  assert.equal(full.text.length, 8192)
  assert.ok(full.text.endsWith("UNKNOWN STEP\t42"))
  const verify = [...get, `repos/${repo}/actions/jobs/${job.id}`]
  const command = [
    "run",
    "view",
    "--repo",
    `github.com/${repo}`,
    "--job",
    String(job.id),
    "--attempt",
    "2",
  ]
  assert.deepEqual(fake.calls, [
    verify,
    [...command, "--log-failed"],
    verify,
    [...command, "--log"],
  ])
})

test("expired or empty logs are unavailable and mismatched jobs are not downloaded", async () => {
  for (const response of [
    { ...job, id: 1 },
    { ...job, run_id: 581 },
    { ...job, run_attempt: 1 },
    { ...job, run_attempt: null },
  ]) {
    const fake = gh(response)
    await assert.rejects(log(logQuery, signal, fake.run), { problem: "unavailable" })
    assert.equal(fake.calls.length, 1)
  }
  for (const result of [new CliError("unavailable"), "\n \u001b[0m"]) {
    await assert.rejects(log(logQuery, signal, gh(job, result).run), { problem: "unavailable" })
  }
})

test("rejects invalid payloads and wrong targets without leaking response data", async () => {
  for (const invalid of ["private-not-json", { error: "private" }]) {
    await assert.rejects(
      list({ repo, kind: "pr", page: 1 }, signal, gh(invalid).run),
      /^Error: Invalid GitHub (response|list)$/,
    )
  }
  const fake = gh({ data: { repository: { issue } } })
  await assert.rejects(
    detail({ repo, kind: "issue", id: 99 }, signal, fake.run),
    /Invalid GitHub discussion/,
  )
})
