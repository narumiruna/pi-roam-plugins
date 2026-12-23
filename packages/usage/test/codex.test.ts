import assert from "node:assert/strict"
import { test } from "node:test"
import { loadCodex, readDays, readLimits, week } from "../src/codex.ts"
import type { Report } from "../src/own.ts"

const claims = { "https://api.openai.com/auth": { chatgpt_account_id: "chosen" } }
const apiKey = `test.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.test`
const dates = week(Date.parse("2026-01-03T00:00Z"))
const quota = { rate_limit: { primary_window: { used_percent: 35, limit_window_seconds: 18000 } } }

test("uses reported window durations, does not fabricate missing counters or dates", () => {
  assert.deepEqual(
    readLimits({
      rate_limit: {
        primary_window: {
          used_percent: "77.5",
          limit_window_seconds: 604800,
          reset_at: "1770000000",
        },
        secondary_window: { used_percent: 0, limit_window_seconds: 18000 },
      },
    }),
    [
      { period: "weekly", used: 77.5, resetAt: 1770000000000 },
      { period: "fiveHours", used: 0 },
    ],
  )
  assert.deepEqual(
    readLimits({
      rate_limit: {
        primary_window: { used_percent: null },
        secondary_window: { used_percent: 100, reset_at: -1 },
      },
    }),
    [{ period: "secondary", used: 100 }],
  )
  assert.deepEqual(readLimits({}), [])
})

test("counts only daily turns in the seven UTC dates; missing and zero stay distinct", () => {
  assert.equal(dates.length, 7)
  assert.equal(dates[0], "2025-12-28")
  assert.equal(dates[6], "2026-01-03")
  const days = readDays(
    {
      group_by: "day",
      data: [
        { date: "2025-12-27", totals: { turns: 111 } },
        { date: "2025-12-28", totals: { turns: 3, text_total_tokens: 300 } },
        { date: "2025-12-29T01:00:00+02:00", totals: { turns: 2 } },
        { date: "2025-12-31", totals: { turns: 0 } },
        { date: "2026-01-03T23:59:00Z", totals: { turns: 9 } },
        { date: "2026-01-04", totals: { turns: 900 } },
      ],
    },
    dates,
  )
  assert.deepEqual(
    days.map((day) => day.turns),
    [5, null, null, 0, null, null, 9],
  )
  for (const turns of [undefined, null, "4", -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => readDays({ data: [{ date: dates[0], totals: { turns } }] }, dates))
  }
  assert.throws(() => readDays({ group_by: "week", data: [] }, dates))
  assert.throws(() => readDays({ data: [{ date: "2025-11-31", totals: { turns: 1 } }] }, dates))
})

test("rejects other origins, missing account claims and cancelled calls before fetching", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({}))
  for (const auth of [{ apiKey, baseUrl: "https://example.org" }, { apiKey: "abc.def.ghi" }, {}]) {
    const sections: Report[] = []
    await loadCodex(auth, new AbortController().signal, (update) => sections.push(update))
    assert.deepEqual(sections, [{ problem: "login" }])
  }
  await loadCodex({ apiKey }, AbortSignal.abort(), () => {})
  assert.equal(fetch.mock.callCount(), 0)
})

test("an unsupported, unverified or duplicate plan skips analytics without losing limits", async (t) => {
  const plus = { id: "chosen", plan_type: "plus" }
  let check: unknown
  const fetch = t.mock.method(globalThis, "fetch", async (url: string) =>
    Response.json(url.endsWith("/usage") ? quota : check),
  )
  for (check of [
    { accounts: [{ ...plus, plan_type: "enterprise" }] },
    { accounts: [{ ...plus, id: "other" }] },
    { accounts: [plus, plus] },
    {
      accounts: { chosen: { account: { account_id: "other", plan_type: "pro" } } },
      account_ordering: ["chosen"],
    },
  ]) {
    const report: Report = {}
    await loadCodex({ apiKey }, new AbortController().signal, (u) => Object.assign(report, u))
    assert.deepEqual(report, {
      limits: [{ period: "fiveHours", used: 35 }],
      history: "unavailable",
    })
  }
  assert.equal(fetch.mock.callCount(), 8)
})

test("quota is published before a slow history response, failures don't expose response bodies", async (t) => {
  const pending = Promise.withResolvers<Response>()
  const first = Promise.withResolvers<Report>()
  const reports: Report[] = []
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.endsWith("/usage")) return Response.json(quota)
    if (url.endsWith("/check"))
      return Response.json({
        account_ordering: ["chosen"],
        accounts: { chosen: { account: { account_id: "chosen", plan_type: "pro" } } },
      })
    return pending.promise
  })
  const loading = loadCodex({ apiKey }, new AbortController().signal, (u) => {
    reports.push(u)
    first.resolve(u)
  })
  assert.deepEqual(await first.promise, { limits: [{ period: "fiveHours", used: 35 }] })
  pending.resolve(new Response("private failure body", { status: 429 }))
  await loading
  assert.deepEqual(reports[1], { history: "rateLimited" })
})

test("rejects oversized usage responses; a separate history result can still succeed", async (t) => {
  const report: Report = {}
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.endsWith("/usage"))
      return Response.json({ ...quota, extra: "a".repeat(2 * 1024 * 1024) })
    if (url.endsWith("/check"))
      return Response.json({ accounts: [{ id: "chosen", plan_type: "plus" }] })
    return Response.json({
      data: [{ date: new URL(url).searchParams.get("end_date"), totals: { turns: 0 } }],
    })
  })
  await loadCodex({ apiKey }, new AbortController().signal, (u) => Object.assign(report, u))
  assert.equal(report.limits, "failed")
  assert.ok(Array.isArray(report.history))
  assert.equal(report.history.at(-1)?.turns, 0)
})
