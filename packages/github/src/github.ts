import { stripVTControlCharacters } from "node:util"
import { CliError, runGh } from "./cli.ts"
import type { Detail, DetailQuery, Kind, Link, ListQuery, Log, LogQuery, Page, Row } from "./own.ts"

const api = ["api", "--hostname", "github.com"]
const get = [...api, "--method", "GET"]
const pageSize = 30
const resources = { issue: "issues?state=all&", pr: "pulls?state=all&", run: "actions/runs?" }
const logLimit = 8192

type Item = Record<string, unknown>

function json(output: string): unknown {
  try {
    return JSON.parse(output)
  } catch {
    throw new Error("Invalid GitHub response")
  }
}

function isItem(value: unknown): value is Item {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function record(value: unknown): Item {
  return isItem(value) ? value : {}
}

function items(value: unknown): Item[] {
  return Array.isArray(value) ? value.filter(isItem) : []
}

function text(value: unknown) {
  return typeof value === "string" ? value : ""
}

function id(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
}

function status(item: Item) {
  return (text(item.conclusion) || text(item.status) || text(item.state) || "unknown").toLowerCase()
}

function row(kind: Kind, item: Item): Row | undefined {
  if (kind === "run") {
    if (!id(item.id) || !id(item.run_number)) return
    const workflow = text(item.name)
    const title = text(item.display_title)
    return {
      kind,
      id: item.id,
      number: item.run_number,
      ...(id(item.run_attempt) ? { attempt: item.run_attempt } : {}),
      title: workflow && title && workflow !== title ? `${workflow} · ${title}` : workflow || title,
      branch: text(item.head_branch),
      updated: text(item.updated_at),
      status: status(item),
    }
  }
  if (!id(item.number) || (kind === "issue" && item.pull_request != null)) return
  const state = text(item.merged_at) ? "merged" : status(item)
  const draft = kind === "pr" && state === "open" && (item.isDraft ?? item.draft) === true
  return {
    kind,
    id: item.number,
    number: item.number,
    title: text(item.title),
    status: draft ? "draft" : state,
    updated: text(item.updatedAt ?? item.updated_at),
    author: text(record(item.author ?? item.user).login),
    ...(kind === "pr" ? { branch: text(item.headRefName ?? record(item.head).ref) } : {}),
    labels: Array.isArray(item.labels)
      ? item.labels.map((label) => text(record(label).name ?? label)).filter(Boolean)
      : [],
  }
}

export async function list(
  { repo, kind, page }: ListQuery,
  signal: AbortSignal,
  run = runGh,
): Promise<Page> {
  const path = `repos/${repo}/${resources[kind]}per_page=${pageSize}&page=${page}`
  const data = json(await run([...get, path], signal))
  const batch = kind === "run" ? record(data).workflow_runs : data
  if (!Array.isArray(batch)) throw new Error("Invalid GitHub list")
  const rows = new Map<number, Row>()
  for (const item of batch.slice(0, pageSize)) {
    const entry = row(kind, record(item))
    if (entry && !rows.has(entry.id)) rows.set(entry.id, entry)
  }
  // The issues endpoint can return an entire page of pull requests.
  return { rows: [...rows.values()], more: page < 1000 && batch.length >= pageSize }
}

const references = `{ totalCount nodes { number title repository { nameWithOwner } } }`
const issueFields = `closedByPullRequestsReferences(first: 30, includeClosedPrs: true) ${references}`
const prFields = `
  isDraft headRefName baseRefName reviewDecision changedFiles
  files(first: 100) { totalCount nodes { path } }
  reviews(last: 20) { totalCount nodes { author { login } body state } }
  closingIssuesReferences(first: 30) ${references}
  statusCheckRollup {
    contexts(first: 100) {
      totalCount nodes {
        ... on StatusContext { context state }
        ... on CheckRun {
          name status conclusion
          checkSuite { workflowRun { url runNumber runAttempt workflow { name } } }
        }
      }
    }
  }`

function discussionQuery(kind: "issue" | "pr") {
  return `query($owner: String!, $name: String!, $number: Int!) {
    repository(owner: $owner, name: $name) {
      ${kind === "issue" ? "issue" : "pullRequest"}(number: $number) {
        number title state updatedAt body author { login }
        labels(first: 30) { totalCount nodes { name } }
        assignees(first: 30) { totalCount nodes { login } }
        comments(last: 30) { totalCount nodes { author { login } body } }
        ${kind === "issue" ? issueFields : prFields}
      }
    }
  }`
}

function addLink(links: Link[], link: Link) {
  if (!links.some((l) => l.kind === link.kind && l.id === link.id && l.attempt === link.attempt))
    links.push(link)
}

// WorkflowRun.databaseId is a GraphQL Int, too small for many run IDs. Use GitHub's
// workflowRun URL, not a third-party check's detailsUrl or a matching branch name.
function workflowLink(repo: string, check: Item): Link | undefined {
  const run = record(record(check.checkSuite).workflowRun)
  const prefix = `https://github.com/${repo.toLowerCase()}/actions/runs/`
  const url = text(run.url).toLowerCase()
  if (!url.startsWith(prefix)) return
  const match = /^([1-9]\d*)(?:\/attempts\/([1-9]\d*))?$/.exec(url.slice(prefix.length))
  if (!match || !id(run.runNumber) || !id(run.runAttempt)) return
  const runId = Number(match[1])
  if (!id(runId) || (match[2] && Number(match[2]) !== run.runAttempt)) return
  return {
    kind: "run",
    id: runId,
    number: run.runNumber,
    attempt: run.runAttempt,
    title: text(record(run.workflow).name),
  }
}

function discussion({ repo, kind, id: number }: DetailQuery, data: unknown): Detail {
  const { repository } = record(record(data).data)
  const { issue, pullRequest } = record(repository)
  const item = record(kind === "issue" ? issue : pullRequest)
  const entry = row(kind, item)
  if (!entry || entry.id !== number) throw new Error("Invalid GitHub discussion")
  const result: Detail = { ...entry, links: [] }
  function nodes(connection: unknown) {
    const { nodes, totalCount } = record(connection)
    const values = items(nodes)
    if (id(totalCount) && totalCount > values.length) result.truncated = true
    return values
  }
  function body(value: unknown, limit: number) {
    const content = text(value)
    if (content.length > limit) result.truncated = true
    return content.slice(0, limit).toWellFormed()
  }
  function comments(connection: unknown) {
    return nodes(connection).map((comment) => ({
      author: text(record(comment.author).login),
      body: body(comment.body, 4000),
      ...(comment.state ? { state: text(comment.state).toLowerCase() } : {}),
    }))
  }
  result.body = body(item.body, 32000)
  result.assignees = nodes(item.assignees)
    .map((user) => text(user.login))
    .filter(Boolean)
  result.comments = comments(item.comments)
  result.labels = nodes(item.labels)
    .map((label) => text(label.name))
    .filter(Boolean)
  const related =
    kind === "issue" ? item.closedByPullRequestsReferences : item.closingIssuesReferences
  for (const ref of nodes(related)) {
    if (
      !id(ref.number) ||
      text(record(ref.repository).nameWithOwner).toLowerCase() !== repo.toLowerCase()
    )
      continue
    addLink(result.links, {
      kind: kind === "issue" ? "pr" : "issue",
      id: ref.number,
      number: ref.number,
      title: text(ref.title),
    })
  }
  if (kind === "issue") return result
  result.base = text(item.baseRefName)
  result.reviewDecision = text(item.reviewDecision).toLowerCase()
  result.reviews = comments(item.reviews)
  result.files = nodes(item.files)
    .map((file) => text(file.path))
    .filter(Boolean)
  if (item.changedFiles === 0 || id(item.changedFiles)) {
    result.changedFiles = item.changedFiles
    if (item.changedFiles > result.files.length) result.truncated = true
  }
  result.checks = nodes(record(item.statusCheckRollup).contexts).map((check) => {
    const link = workflowLink(repo, check)
    if (link) addLink(result.links, link)
    return { name: text(check.name ?? check.context), status: status(check) }
  })
  return result
}

async function workflow(
  { repo, id: runId, attempt }: DetailQuery,
  signal: AbortSignal,
  run: typeof runGh,
): Promise<Detail> {
  const path = `repos/${repo}/actions/runs/${runId}`
  const data = record(
    json(await run([...get, attempt ? `${path}/attempts/${attempt}` : path], signal)),
  )
  const entry = row("run", data)
  if (!entry || entry.id !== runId || (attempt && entry.attempt !== attempt))
    throw new Error("Invalid GitHub run")
  const links: Link[] = []
  for (const pr of items(data.pull_requests)) {
    if (
      id(pr.number) &&
      text(pr.url).toLowerCase() ===
        `https://api.github.com/repos/${repo.toLowerCase()}/pulls/${pr.number}`
    )
      addLink(links, { kind: "pr", id: pr.number, number: pr.number, title: "" })
  }
  if (!entry.attempt) return { ...entry, links, truncated: true }
  const jobsPath = `${path}/attempts/${entry.attempt}/jobs?per_page=100`
  const response = record(json(await run([...get, jobsPath], signal)))
  if (!Array.isArray(response.jobs)) throw new Error("Invalid GitHub jobs")
  const jobs = []
  for (const job of items(response.jobs).slice(0, 100)) {
    if (
      !id(job.id) ||
      job.run_id !== runId ||
      (job.run_attempt != null && job.run_attempt !== entry.attempt)
    )
      continue
    jobs.push({
      id: job.id,
      name: text(job.name),
      status: status(job),
      steps: items(job.steps).map((step) => ({ name: text(step.name), status: status(step) })),
    })
  }
  const truncated =
    jobs.length < response.jobs.length ||
    (id(response.total_count) && jobs.length < response.total_count)
  return { ...entry, links, jobs, truncated }
}

export async function detail(
  query: DetailQuery,
  signal: AbortSignal,
  run = runGh,
): Promise<Detail> {
  if (query.kind === "run") return workflow(query, signal, run)
  const [owner, name] = query.repo.split("/")
  const stdout = await run(
    [
      ...api,
      "graphql",
      "-f",
      `query=${discussionQuery(query.kind)}`,
      "-f",
      `owner=${owner}`,
      "-f",
      `name=${name}`,
      "-F",
      `number=${query.id}`,
    ],
    signal,
  )
  return discussion(query, json(stdout))
}

export async function log(query: LogQuery, signal: AbortSignal, run = runGh): Promise<Log> {
  // gh run view ignores a positional run ID when --job is given.
  const path = `repos/${query.repo}/actions/jobs/${query.job}`
  const job = record(json(await run([...get, path], signal)))
  if (job.id !== query.job || job.run_id !== query.run || job.run_attempt !== query.attempt)
    throw new CliError("unavailable")
  const output = await run(
    [
      "run",
      "view",
      "--repo",
      `github.com/${query.repo}`,
      "--job",
      String(query.job),
      "--attempt",
      String(query.attempt),
      query.failed ? "--log-failed" : "--log",
    ],
    signal,
  )
  const cleaned = stripVTControlCharacters(output)
    .replace(/\r\n?/g, "\n")
    .replace(/[\p{Cc}\p{Cf}]/gu, (c) => (c === "\n" || c === "\t" ? c : ""))
    .trim()
  if (!cleaned) throw new CliError("unavailable")
  return { text: cleaned.slice(-logLimit).toWellFormed(), truncated: cleaned.length > logLimit }
}
