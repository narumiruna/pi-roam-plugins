import type { RequestAuth } from "@earendil-works/pi-roam/v1/providers"
import type { Day, Limit, Problem, Report } from "./own.ts"

const BACKEND = "https://chatgpt.com/backend-api"
const PERSONAL = new Set(["free", "go", "plus", "pro", "prolite", "promax"])
const MAX_BYTES = 2 * 1024 * 1024

function record(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === "object" && !Array.isArray(value))
    return value as Record<string, unknown>
}

function numeric(value: unknown) {
  if (typeof value === "string" && value.trim()) value = Number(value)
  if (typeof value === "number" && Number.isFinite(value)) return value
}

export function readLimits(payload: unknown): Limit[] {
  const rates = record(record(payload)?.rate_limit)
  const limits: Limit[] = []
  for (const position of ["primary", "secondary"] as const) {
    const item = record(rates?.[`${position}_window`])
    const used = numeric(item?.used_percent)
    if (used === undefined || used < 0) continue
    const duration = numeric(item?.limit_window_seconds)
    const period = duration === 18_000 ? "fiveHours" : duration === 604_800 ? "weekly" : position
    const reset = numeric(item?.reset_at)
    const limit: Limit = { period, used }
    if (reset !== undefined && reset > 0 && Number.isSafeInteger(reset) && reset <= 8.64e12)
      limit.resetAt = reset * 1000
    limits.push(limit)
  }
  return limits
}

function personalPlan(payload: unknown, id: string) {
  const data = record(payload)
  let plan: unknown
  if (Array.isArray(data?.accounts)) {
    const matches = data.accounts.filter((item) => record(item)?.id === id)
    if (matches.length !== 1) return false
    plan = record(matches[0])?.plan_type
  } else {
    const accounts = record(data?.accounts)
    const order = data?.account_ordering
    if (!accounts || !Array.isArray(order) || order.filter((key) => key === id).length !== 1)
      return false
    for (const [key, value] of Object.entries(accounts)) {
      if (key === "default") continue
      const account = record(record(value)?.account)
      if ((key === id) !== (account?.account_id === id)) return false
      if (key === id) plan = account?.plan_type
    }
  }
  return typeof plan === "string" && PERSONAL.has(plan)
}

function utcDay(ms: number) {
  return new Date(ms).toISOString().slice(0, 10)
}

function dateOf(value: unknown) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d))?$/i.test(value)
  )
    throw new Error("Invalid day")
  if (utcDay(Date.parse(value.slice(0, 10))) !== value.slice(0, 10)) throw new Error("Invalid day")
  return utcDay(Date.parse(value))
}

export function week(now: number) {
  return Array.from({ length: 7 }, (_, i) => utcDay(now - (6 - i) * 86_400_000))
}

export function readDays(payload: unknown, dates: string[]): Day[] {
  const report = record(payload)
  if (!Array.isArray(report?.data) || (report.group_by != null && report.group_by !== "day"))
    throw new Error("Not a daily report")
  const totals = new Map<string, number>()
  let sum = 0
  for (const item of report.data) {
    const row = record(item)
    const date = dateOf(row?.date)
    if (!dates.includes(date)) continue
    const turns = record(row?.totals)?.turns
    if (typeof turns !== "number" || !Number.isSafeInteger(turns) || turns < 0)
      throw new Error("Invalid message count")
    sum += turns
    if (!Number.isSafeInteger(sum)) throw new Error("Invalid total")
    totals.set(date, (totals.get(date) ?? 0) + turns)
  }
  return dates.map((date) => ({ date, turns: totals.get(date) ?? null }))
}

// The token is already authorized by Roam. Its account claim only routes the request.
function accountId({ apiKey, baseUrl }: RequestAuth["auth"]) {
  if (
    baseUrl !== undefined &&
    ![BACKEND, `${BACKEND}/`, `${BACKEND}/codex`, `${BACKEND}/codex/`].includes(baseUrl)
  )
    return
  const body = apiKey && /^[\w-]+\.([\w-]+)\.[\w-]+$/.exec(apiKey)?.[1]
  if (!body) return
  try {
    const claims = JSON.parse(Buffer.from(body, "base64url").toString())
    const id = claims?.["https://api.openai.com/auth"]?.chatgpt_account_id
    if (typeof id === "string" && /^[\w-]{1,256}$/.test(id)) return id
  } catch {
    return undefined
  }
}

class RequestError extends Error {
  readonly problem: Problem
  constructor(problem: Problem) {
    super(problem)
    this.problem = problem
  }
}

async function json(response: Response): Promise<unknown> {
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => {})
    if (response.status === 401) throw new RequestError("login")
    if (response.status === 403 || response.status === 404) throw new RequestError("unavailable")
    if (response.status === 429) throw new RequestError("rateLimited")
    throw new RequestError("failed")
  }
  let length = 0
  const chunks: Uint8Array[] = []
  for await (const chunk of response.body) {
    length += chunk.byteLength
    if (length > MAX_BYTES) throw new RequestError("failed")
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString())
}

export async function loadCodex(
  auth: RequestAuth["auth"],
  signal: AbortSignal,
  publish: (update: Report) => void,
) {
  const id = accountId(auth)
  if (!id) return publish({ problem: "login" })
  const get = async (path: string) => {
    signal.throwIfAborted()
    return json(
      await fetch(`${BACKEND}/wham/${path}`, {
        signal,
        redirect: "error",
        headers: { Authorization: `Bearer ${auth.apiKey}`, "ChatGPT-Account-ID": id },
      }),
    )
  }
  function failure(error: unknown): Problem {
    if (signal.aborted) return "timeout"
    return error instanceof RequestError ? error.problem : "failed"
  }
  async function limits() {
    const rows = readLimits(await get("usage"))
    return rows.length ? rows : ("unavailable" as const)
  }
  const history = async () => {
    if (!personalPlan(await get("accounts/check"), id)) return "unavailable" as const
    const dates = week(Date.now())
    const query = new URLSearchParams({
      start_date: dates[0],
      end_date: dates[6],
      group_by: "day",
      workspace_user: "true",
    })
    const days = readDays(await get(`analytics/daily-workspace-usage-counts?${query}`), dates)
    return days.some((day) => day.turns !== null) ? days : ("unavailable" as const)
  }
  await Promise.all([
    limits()
      .catch(failure)
      .then((limits) => publish({ limits })),
    history()
      .catch(failure)
      .then((history) => publish({ history })),
  ])
}
