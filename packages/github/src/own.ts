import {
  arr,
  bool,
  int,
  method,
  obj,
  oneOf,
  opt,
  Server,
  SessionId,
  type Static,
  str,
  union,
} from "@earendil-works/pi-roam/v1"
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness"
import { githubPlugin } from "../plugin.ts"

export const Kind = oneOf("issue", "pr", "run")
export type Kind = Static<typeof Kind>
export const Problem = oneOf(
  "missing",
  "login",
  "denied",
  "rateLimited",
  "timeout",
  "tooLarge",
  "unavailable",
  "invalid",
  "failed",
)
export type Problem = Static<typeof Problem>
const ErrorResult = obj({ error: Problem })
const Repo = str({ min: 3, max: 150 })
const Id = int({ min: 1, max: Number.MAX_SAFE_INTEGER })
const target = { kind: Kind, id: Id, attempt: opt(Id) }
const fields = {
  ...target,
  number: Id,
  title: str(),
  status: str(),
  updated: str(),
  author: opt(str()),
  branch: opt(str()),
  labels: opt(arr(str())),
}
export const Row = obj(fields)
export type Row = Static<typeof Row>
export const Link = obj({ ...target, title: str(), number: opt(Id) })
export type Link = Static<typeof Link>
const Comment = obj({ author: str(), body: str(), state: opt(str()) })
const Step = obj({ name: str(), status: str() })
export const Job = obj({ id: Id, name: str(), status: str(), steps: arr(Step) })
export type Job = Static<typeof Job>
export const Detail = obj({
  ...fields,
  body: opt(str()),
  assignees: opt(arr(str())),
  comments: opt(arr(Comment)),
  reviews: opt(arr(Comment)),
  reviewDecision: opt(str()),
  base: opt(str()),
  files: opt(arr(str())),
  changedFiles: opt(int()),
  checks: opt(arr(Step)),
  links: arr(Link),
  jobs: opt(arr(Job)),
  truncated: opt(bool()),
})
export type Detail = Static<typeof Detail>
export const ListQuery = obj({ repo: Repo, kind: Kind, page: int({ min: 1, max: 1000 }) })
export type ListQuery = Static<typeof ListQuery>
export const DetailQuery = obj({ repo: Repo, ...target })
export type DetailQuery = Static<typeof DetailQuery>
export const LogQuery = obj({ repo: Repo, run: Id, attempt: Id, job: Id, failed: bool() })
export type LogQuery = Static<typeof LogQuery>
export const Page = obj({ rows: arr(Row), more: bool() })
export type Page = Static<typeof Page>
export const Log = obj({ text: str(), truncated: bool() })
export type Log = Static<typeof Log>
export type Result<T> = T | { error: Problem }
export const GitHub = githubPlugin.remote("browser", {
  version: 1,
  params: { session: SessionId, conversation: ConversationKey },
  hostAddress: () => Server(),
  admission: obj({}),
  methods: {
    repositories: method(undefined, union([obj({ repos: arr(str()) }), ErrorResult])),
    list: method(ListQuery, union([Page, ErrorResult])),
    detail: method(DetailQuery, union([Detail, ErrorResult])),
    log: method(LogQuery, union([Log, ErrorResult])),
  },
})
