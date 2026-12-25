import {
  ChevronRightIcon,
  CodeIcon,
  RefreshIcon,
  SearchIcon,
  useMessages,
} from "@earendil-works/pi-roam/v1/web"
import {
  type KeyboardEvent,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import { DetailView, StatusBadge } from "./detail.tsx"
import styles from "./github.module.css"
import { messages } from "./messages.ts"
import type {
  Detail,
  DetailQuery,
  Kind,
  Link,
  ListQuery,
  Log,
  LogQuery,
  Page,
  Problem,
  Result,
  Row,
} from "./own.ts"
import { Reference } from "./reference.tsx"
import { validRepo } from "./repo.ts"

export type Client = {
  repositories: (signal: AbortSignal) => Promise<Result<{ repos: string[] }>>
  list: (query: ListQuery, signal: AbortSignal) => Promise<Result<Page>>
  detail: (query: DetailQuery, signal: AbortSignal) => Promise<Result<Detail>>
  log: (query: LogQuery, signal: AbortSignal) => Promise<Result<Log>>
}
type Props = { client: Client; insert: (text: string) => boolean }

// Lists and details share a single foreground request. Log accordions own their requests independently.
function useRequest() {
  const active = useRef<AbortController>(undefined)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<{ problem: Problem; retry: () => void }>()
  useLayoutEffect(() => () => active.current?.abort(), [])
  function clear() {
    active.current?.abort()
    setFailure(undefined)
    setPending(false)
  }
  async function run<T extends object>(
    read: (signal: AbortSignal) => Promise<Result<T>>,
    apply: (value: T) => void,
  ) {
    clear()
    const controller = new AbortController()
    active.current = controller
    setPending(true)
    const result = await read(controller.signal).catch(() => ({ error: "failed" as const }))
    if (controller.signal.aborted) return
    setPending(false)
    if ("error" in result) setFailure({ problem: result.error, retry: () => void run(read, apply) })
    else apply(result)
  }
  return { pending, failure, run, clear }
}

function Message({ problem, retry }: { problem: Problem; retry: () => void }) {
  const { t } = useMessages(messages)
  return (
    <div role="alert" className={styles.notice}>
      {t(problem)}
      <button type="button" onClick={retry}>
        {t("retry")}
      </button>
    </div>
  )
}

export function Pane({ client, insert }: Props) {
  const { t } = useMessages(messages)
  const [repos, setRepos] = useState<string[]>([])
  const [repo, setRepo] = useState("")
  const [manual, setManual] = useState(false)
  const [name, setName] = useState("")
  const discovery = useRequest()
  function scan() {
    setRepo("")
    setManual(false)
    setName("")
    setRepos([])
    void discovery.run(client.repositories, ({ repos }) => {
      setRepos(repos)
      setManual(!repos.length)
      if (repos.length === 1) setRepo(repos[0])
    })
  }
  const firstScan = useEffectEvent(scan)
  useEffect(() => {
    const init = setTimeout(firstScan, 0)
    return () => clearTimeout(init)
  }, [])
  return (
    <section aria-label={t("title")} className={styles.pane}>
      <header className={styles.header}>
        <strong>
          <CodeIcon size={18} />
          GitHub
        </strong>
        <select
          aria-label={t("repo")}
          value={manual ? "other" : repo}
          disabled={discovery.pending}
          onChange={(e) => {
            const v = e.target.value
            setManual(v === "other")
            setRepo(v === "other" ? "" : v)
            setName("")
          }}
        >
          <option value="" disabled>
            {t("pick")}
          </option>
          {repos.map((r) => (
            <option key={r}>{r}</option>
          ))}
          <option value="other">{t("other")}</option>
        </select>
        <button
          type="button"
          title={t("scan")}
          aria-label={t("scan")}
          disabled={discovery.pending}
          onClick={scan}
        >
          <SearchIcon size={17} />
        </button>
      </header>
      {discovery.pending && <p role="status">{t("loading")}</p>}
      {discovery.failure && <Message {...discovery.failure} />}
      {manual && (
        <form
          className={styles.manual}
          onSubmit={(e) => {
            e.preventDefault()
            const v = name.trim()
            if (!validRepo(v)) return
            setRepos((prev) => (prev.includes(v) ? prev : [...prev, v]))
            setRepo(v)
            setManual(false)
            discovery.clear()
          }}
        >
          <div className={styles.actions}>
            <input
              aria-label={t("manual")}
              placeholder="owner/repository"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={150}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <button type="submit" disabled={!validRepo(name.trim())}>
              {t("browse")}
            </button>
          </div>
          {name && !validRepo(name.trim()) && <p>{t("invalid")}</p>}
        </form>
      )}
      {repo && <Repository key={repo} repo={repo} client={client} insert={insert} />}
    </section>
  )
}

type ListState = {
  query: string
  status: string
  rows: Row[]
  page: number
  more: boolean
  scroll: number
}
const empty: ListState = { query: "", status: "", rows: [], page: 0, more: false, scroll: 0 }
const tabs: Kind[] = ["issue", "pr", "run"]
type Entry = { link: Link; detail?: Detail; scroll: number }
function keyOf(target: Link) {
  return `${target.kind}:${target.id}`
}

function Repository({ client, repo, insert }: Props & { repo: string }) {
  const { t, locale } = useMessages(messages)
  const [tab, setTab] = useState<Kind>("issue")
  const [lists, setLists] = useState({ issue: empty, pr: empty, run: empty })
  const [trail, setTrail] = useState<Entry[]>([])
  const [excerpt, setExcerpt] = useState("")
  const main = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const restore = useRef<{ target: string; scroll: number }>(undefined)
  const request = useRequest()
  const list = lists[tab]
  const current = trail.at(-1)
  const detail = current?.detail
  const visible = current?.link.kind ?? tab
  function update(values: Partial<ListState>, kind = tab) {
    setLists((prev) => ({ ...prev, [kind]: { ...prev[kind], ...values } }))
  }
  function load(kind: Kind, page = 1) {
    void request.run(
      (signal) => client.list({ repo, kind, page }, signal),
      ({ rows, more }) => {
        const combined = new Map((page > 1 ? lists[kind].rows : []).map((row) => [row.id, row]))
        for (const row of rows) combined.set(row.id, row)
        update({ rows: [...combined.values()], page, more, scroll: 0 }, kind)
        if (page === 1 && main.current) main.current.scrollTop = 0
      },
    )
  }
  const firstLoad = useEffectEvent(() => {
    if (tab === "issue" && !request.pending && !list.page) load("issue")
  })
  useEffect(() => {
    const init = setTimeout(firstLoad, 0)
    return () => clearTimeout(init)
  }, [])

  function changeTab(kind: Kind) {
    if (!current && tab === kind) return
    if (!current) update({ scroll: main.current?.scrollTop ?? 0 })
    request.clear()
    setTrail([])
    setTab(kind)
    setExcerpt("")
    restore.current = { target: "", scroll: lists[kind].scroll }
    if (!lists[kind].page) load(kind)
  }
  function back(length: number) {
    request.clear()
    setExcerpt("")
    restore.current = {
      target: keyOf(trail[length].link),
      scroll: trail[length - 1]?.scroll ?? list.scroll,
    }
    setTrail(trail.slice(0, length))
  }
  function read(path: Entry[]) {
    const entry = path[path.length - 1]
    const { kind, id, attempt } = entry.link
    setExcerpt("")
    setTrail(path)
    void request.run(
      (signal) => client.detail({ repo, kind, id, attempt }, signal),
      (value) => {
        setTrail([...path.slice(0, -1), { ...entry, detail: value }])
      },
    )
  }
  function open(link: Link) {
    const at = trail.findIndex(
      (row) => keyOf(row.link) === keyOf(link) && row.link.attempt === link.attempt,
    )
    if (at !== -1) {
      if (at < trail.length - 1) back(at + 1)
      return
    }
    const scroll = main.current?.scrollTop ?? 0
    if (!current) update({ scroll })
    read([...trail.map((row) => (row === current ? { ...row, scroll } : row)), { link, scroll: 0 }])
  }
  function refresh() {
    if (current) read([...trail.slice(0, -1), { link: current.link, scroll: 0 }])
    else load(tab)
  }
  useLayoutEffect(() => {
    const area = main.current
    if (!area) return
    const prior = restore.current
    restore.current = undefined
    area.scrollTop = prior?.scroll ?? 0
    if (prior?.target)
      area
        .querySelector<HTMLElement>(`[data-target="${prior.target}"]`)
        ?.focus({ preventScroll: true })
    else if (detail) area.querySelector("h3")?.focus({ preventScroll: true })
  }, [current, tab])

  const term = list.query.trim().toLowerCase()
  const matches = list.rows.filter(
    (row) =>
      (!list.status || row.status === list.status) &&
      [row.title, `#${row.number}`, row.author, row.branch, ...(row.labels ?? [])]
        .join(" ")
        .toLowerCase()
        .includes(term),
  )
  function keyboard(e: KeyboardEvent<HTMLFieldSetElement>) {
    if (e.nativeEvent.isComposing || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented)
      return
    const target = e.target as HTMLElement
    if (e.key === "Enter" && target === search.current && matches[0]) {
      e.preventDefault()
      open(matches[0])
      return
    }
    if (target.closest("input,textarea,select,[contenteditable]")) return
    if (e.key === "/" && search.current) {
      e.preventDefault()
      search.current.focus()
    }
    if (e.key === "Escape" && current) {
      e.preventDefault()
      e.stopPropagation()
      back(trail.length - 1)
    }
  }
  return (
    <fieldset aria-label={repo} className={styles.browser} onKeyDown={keyboard}>
      <div className={styles.tabs}>
        {tabs.map((kind) => (
          <button
            type="button"
            key={kind}
            aria-pressed={kind === visible}
            onClick={() => changeTab(kind)}
          >
            {t(kind)}
          </button>
        ))}
        <button
          type="button"
          disabled={request.pending}
          onClick={refresh}
          title={t("refresh")}
          aria-label={t("refresh")}
        >
          <RefreshIcon size={17} />
        </button>
      </div>
      {current ? (
        <nav className={styles.path} aria-label={t("path")}>
          <button type="button" onClick={() => back(0)}>
            {t(tab)}
          </button>
          {trail.map((step, i) => {
            const number = step.detail?.number ?? step.link.number
            const label = number ? `#${number}` : t(step.link.kind)
            return (
              <span key={`${keyOf(step.link)}:${step.link.attempt}`}>
                <ChevronRightIcon size={14} />
                {step === current ? (
                  <b aria-current="page">{label}</b>
                ) : (
                  <button type="button" title={step.link.title} onClick={() => back(i + 1)}>
                    {label}
                  </button>
                )}
              </span>
            )
          })}
        </nav>
      ) : (
        <div className={styles.filters}>
          <label>
            <SearchIcon size={16} />
            <input
              ref={search}
              type="search"
              value={list.query}
              aria-label={t("search")}
              placeholder={t("search")}
              onChange={(e) => update({ query: e.target.value })}
            />
          </label>
          <select
            value={list.status}
            aria-label={t("filter")}
            onChange={(e) => update({ status: e.target.value })}
          >
            <option value="">{t("all")}</option>
            {[...new Set([...list.rows.map((row) => row.status), list.status].filter(Boolean))].map(
              (status) => (
                <option key={status} value={status}>
                  {t("statusLabel", status)}
                </option>
              ),
            )}
          </select>
        </div>
      )}
      <div className={styles.content} ref={main}>
        {current ? (
          detail && (
            <>
              <DetailView
                key={keyOf(detail)}
                detail={detail}
                repo={repo}
                onOpen={open}
                loadLog={client.log}
                onExcerpt={setExcerpt}
              />
              <Reference
                key={`ref:${keyOf(detail)}`}
                repo={repo}
                detail={detail}
                excerpt={excerpt}
                insert={insert}
              />
            </>
          )
        ) : (
          <>
            {matches.map((row) => (
              <button
                key={row.id}
                type="button"
                className={styles.row}
                data-target={keyOf(row)}
                onClick={() => open(row)}
              >
                <span className={styles.summary}>
                  <strong>{row.title}</strong>
                  <StatusBadge status={row.status} />
                </span>
                <small>
                  {[
                    `#${row.number}`,
                    row.author,
                    row.branch,
                    ...(row.labels ?? []),
                    row.updated && Number.isFinite(Date.parse(row.updated))
                      ? new Date(row.updated).toLocaleDateString(locale)
                      : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </button>
            ))}
            {!matches.length && !request.failure && !request.pending && list.page > 0 && (
              <div className={styles.notice}>
                {list.query || list.status ? (
                  <>
                    {t("noMatch")}
                    <button type="button" onClick={() => update({ status: "", query: "" })}>
                      {t("clear")}
                    </button>
                  </>
                ) : (
                  t("empty")
                )}
              </div>
            )}
            {list.more && !request.failure && (
              <button
                type="button"
                disabled={request.pending}
                className={styles.more}
                onClick={() => load(tab, list.page + 1)}
              >
                {t("more")}
              </button>
            )}
          </>
        )}
        {request.failure && <Message {...request.failure} />}
        {request.pending && <p role="status">{t("loading")}</p>}
      </div>
    </fieldset>
  )
}
