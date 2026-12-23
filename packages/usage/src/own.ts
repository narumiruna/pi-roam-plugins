import {
  arr,
  int,
  method,
  nul,
  num,
  obj,
  oneOf,
  opt,
  Server,
  SessionId,
  type Static,
  str,
  union,
} from "@earendil-works/pi-roam/v1"
import { usagePlugin } from "../plugin.ts"

const Limit = obj({
  period: oneOf("fiveHours", "weekly", "primary", "secondary"),
  used: num(),
  resetAt: opt(int()),
})
export type Limit = Static<typeof Limit>

const Day = obj({ date: str(), turns: union([int({ min: 0 }), nul()]) })
export type Day = Static<typeof Day>

const Problem = oneOf("login", "ambiguous", "unavailable", "failed", "rateLimited", "timeout")
export type Problem = Static<typeof Problem>

// A missing section is still loading. A missing day within a report is not a zero.
const Report = obj({
  problem: opt(Problem),
  limits: opt(union([arr(Limit), Problem])),
  history: opt(union([arr(Day), Problem])),
  checkedAt: opt(int()),
})
export type Report = Static<typeof Report>

export const Usage = usagePlugin.remote("report", {
  version: 1,
  params: { session: SessionId, pane: str({ min: 1, max: 64 }) },
  hostAddress: () => Server(),
  admission: obj({}),
  state: { report: Report },
  methods: { refresh: method() },
})
