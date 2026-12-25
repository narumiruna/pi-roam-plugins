import {
  BoltIcon,
  CallSplitIcon,
  ChevronRightIcon,
  ErrorIcon,
  InfoIcon,
  OpenInNewIcon,
  useMessages,
} from "@earendil-works/pi-roam/v1/web"
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react"
import styles from "./detail.module.css"
import { GitHubMarkdown } from "./markdown.tsx"
import { messages } from "./messages.ts"
import type { Detail, Job, Link, Log, LogQuery, Result } from "./own.ts"

type Props = {
  repo: string
  detail: Detail
  onOpen: (target: Link) => void
  loadLog: (query: LogQuery, signal: AbortSignal) => Promise<Result<Log>>
  onExcerpt: (text: string) => void
}

const kinds = { issue: "Issue", pr: "PR", run: "Run" }
const icons = { issue: InfoIcon, pr: CallSplitIcon, run: BoltIcon }
const failed = (status: string) =>
  ["failure", "error", "timed_out", "startup_failure"].includes(status)

function tone(status: string) {
  if (failed(status)) return "negative"
  if (["open", "success", "approved", "merged"].includes(status)) return "positive"
  if (
    [
      "in_progress",
      "queued",
      "pending",
      "changes_requested",
      "review_required",
      "action_required",
    ].includes(status)
  )
    return "warning"
}

export function StatusBadge({ status }: { status: string }) {
  const { t } = useMessages(messages)
  return (
    <span className={styles.badge} data-tone={tone(status)}>
      {t("statusLabel", status)}
    </span>
  )
}

export function detailUrl(repo: string, { kind, id, number, attempt }: Detail) {
  const path =
    kind === "run"
      ? `actions/runs/${id}${attempt ? `/attempts/${attempt}` : ""}`
      : `${kind === "pr" ? "pull" : "issues"}/${number}`
  return `https://github.com/${repo}/${path}`
}

export function DetailView({ detail, repo, onOpen, loadLog, onExcerpt }: Props) {
  const { t, locale } = useMessages(messages)
  const { kind, number, branch, base, attempt, labels, assignees, comments } = detail
  const url = detailUrl(repo, detail)
  const Icon = failed(detail.status) ? ErrorIcon : icons[kind]
  const date = new Date(detail.updated)
  const meta = [
    detail.author,
    branch && base ? `${branch} → ${base}` : branch,
    attempt && t("detailAttempt", attempt),
    Number.isFinite(date.getTime()) &&
      date.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }),
  ]
    .filter(Boolean)
    .join(" · ")

  return (
    <article className={styles.detail}>
      <div className={styles.heading}>
        <a href={url} target="_blank" rel="noopener noreferrer" title={t("detailOpen")}>
          <Icon size={16} className={failed(detail.status) ? styles.negative : styles.icon} />
          {kinds[kind]} #{number} <OpenInNewIcon size={14} />
        </a>
        <StatusBadge status={detail.status} />
      </div>
      <h3 tabIndex={-1}>{detail.title || `${kinds[kind]} #${number}`}</h3>
      {meta && <small>{meta}</small>}
      {labels?.length || assignees?.length ? (
        <div className={styles.tags}>
          {labels?.map((label) => (
            <span key={label}>{label}</span>
          ))}
          {assignees?.length ? <span>{t("detailAssignees", assignees.join(", "))}</span> : null}
        </div>
      ) : null}
      {detail.truncated && <p className={styles.warning}>{t("detailTruncated")}</p>}
      {detail.body ? (
        <GitHubMarkdown text={detail.body} />
      ) : (
        kind !== "run" && <p className={styles.muted}>{t("detailNoBody")}</p>
      )}
      {kind === "run" && (
        <Jobs repo={repo} detail={detail} loadLog={loadLog} onExcerpt={onExcerpt} />
      )}
      {kind === "pr" && <Reviews detail={detail} />}
      <Relations detail={detail} onOpen={onOpen} />
      {kind === "pr" && <Changes detail={detail} url={url} />}
      {comments && (
        <section className={styles.thread}>
          <strong>
            {t("detailComments")} · {comments.length}
          </strong>
          <Comments comments={comments} />
        </section>
      )}
    </article>
  )
}

function Relations({ detail, onOpen }: Pick<Props, "detail" | "onOpen">) {
  const { t } = useMessages(messages)
  if (!detail.links.length) return <p className={styles.muted}>{t("detailNoLinks")}</p>
  const links = detail.links.toSorted((a, b) => Number(b.kind === "run") - Number(a.kind === "run"))
  return links.map((link) => {
    const Icon = icons[link.kind]
    return (
      <button
        type="button"
        key={`${link.kind}:${link.id}:${link.attempt}`}
        className={styles.link}
        data-target={`${link.kind}:${link.id}`}
        onClick={() => onOpen(link)}
      >
        <Icon size={16} className={styles.icon} />
        <span>
          <small>{t("detailRelation", kinds[link.kind])}</small>{" "}
          {link.number !== undefined && `#${link.number} `}
          {link.title}
        </span>
        <ChevronRightIcon size={16} />
      </button>
    )
  })
}

function Comments({ comments }: Pick<Detail, "comments">) {
  const { t } = useMessages(messages)
  return comments?.map((comment, index) => (
    <div className={styles.comment} key={`${comment.author}:${index}`}>
      <strong>
        {comment.author}
        {comment.state && ` · ${t("statusLabel", comment.state)}`}
      </strong>
      {comment.body && <GitHubMarkdown text={comment.body} />}
    </div>
  ))
}

function Reviews({ detail }: { detail: Detail }) {
  const { t } = useMessages(messages)
  if (!detail.reviewDecision && !detail.reviews?.length) return null
  const decision = detail.reviewDecision && <StatusBadge status={detail.reviewDecision} />
  if (detail.reviews && detail.reviews.length > 1) {
    return (
      <details className={styles.box}>
        <summary>
          {t("detailReviews")} · {detail.reviews.length} {decision}
        </summary>
        <Comments comments={detail.reviews} />
      </details>
    )
  }
  return (
    <section>
      <strong>{t("detailReviews")}</strong> {decision}
      <Comments comments={detail.reviews} />
    </section>
  )
}

function Changes({ detail, url }: { detail: Detail; url: string }) {
  const { t } = useMessages(messages)
  const { files = [], changedFiles, checks } = detail
  const failures = checks?.filter((check) => failed(check.status)).length
  const count =
    changedFiles !== undefined && files.length < changedFiles
      ? t("detailFileCount", files.length, changedFiles)
      : files.length
  return (
    <>
      {checks &&
        (checks.length ? (
          <details className={styles.box}>
            <summary>
              {t("detailChecks")} · {checks.length}
              {failures ? (
                <span className={styles.negative}> · {t("detailFailedChecks", failures)}</span>
              ) : null}
            </summary>
            <Steps steps={checks} />
          </details>
        ) : (
          <p className={styles.muted}>{t("detailNoChecks")}</p>
        ))}
      <details className={styles.box}>
        <summary>
          {t("detailFiles")}
          {(changedFiles !== undefined || files.length > 0) && ` · ${count}`}
        </summary>
        {files.map((file) => (
          <code key={file}>{file}</code>
        ))}
        <a href={`${url}/files`} target="_blank" rel="noopener noreferrer">
          {t("detailDiff")} <OpenInNewIcon size={14} />
        </a>
      </details>
    </>
  )
}

function Steps({ steps }: Pick<Job, "steps">) {
  return steps.map((step, index) => (
    <div className={styles.step} key={`${step.name}:${index}`}>
      <span>{step.name}</span>
      <StatusBadge status={step.status} />
    </div>
  ))
}

type RunProps = Pick<Props, "repo" | "detail" | "loadLog">

function Jobs({ onExcerpt, ...run }: RunProps & Pick<Props, "onExcerpt">) {
  const { t } = useMessages(messages)
  const { jobs } = run.detail
  if (!jobs?.length) return <p className={styles.muted}>{t("detailNoJobs")}</p>
  const failures = jobs.filter((job) => failed(job.status))
  const first = failures[0]
  return (
    <div className={styles.jobs}>
      {first && (
        <>
          {jobs.length > 1 && !run.detail.truncated && (
            <p>{t("detailFailedJobs", failures.length, jobs.length)}</p>
          )}
          <strong className={styles.negative}>
            <ErrorIcon size={16} /> {first.name} · {t("statusLabel", first.status)}
          </strong>
          <JobLog {...run} job={first} failedOnly onExcerpt={onExcerpt} />
        </>
      )}
      <details open={!first}>
        <summary>
          {t("detailJobs")} · {jobs.length}
        </summary>
        {jobs.map((job) => (
          <JobRow
            key={job.id}
            {...run}
            job={job}
            failedOnly={job !== first && failed(job.status)}
          />
        ))}
      </details>
    </div>
  )
}

function JobRow({ job, ...props }: RunProps & { job: Job; failedOnly: boolean }) {
  const { t } = useMessages(messages)
  const [requested, setRequested] = useState(false)
  return (
    <details
      className={styles.box}
      onToggle={(e) => {
        if (e.currentTarget.open) setRequested(true)
      }}
    >
      <summary>
        {job.name} <StatusBadge status={job.status} />
      </summary>
      {requested && (
        <>
          {job.steps.length ? (
            <Steps steps={job.steps} />
          ) : (
            <p className={styles.muted}>{t("detailNoSteps")}</p>
          )}
          <JobLog {...props} job={job} />
        </>
      )}
    </details>
  )
}

function JobLog({
  repo,
  detail,
  job,
  failedOnly,
  loadLog,
  onExcerpt,
}: RunProps & { job: Job; failedOnly: boolean; onExcerpt?: Props["onExcerpt"] }) {
  const { t } = useMessages(messages)
  const [result, setResult] = useState<Result<Log>>()
  const [retry, setRetry] = useState(0)
  const failedSteps = failedOnly
    ? job.steps
        .filter((step) => failed(step.status))
        .map((step) => step.name)
        .join(" · ")
    : ""
  const read = useEffectEvent(async (signal: AbortSignal) => {
    if (!detail.attempt) return
    const query = { repo, run: detail.id, attempt: detail.attempt, job: job.id, failed: failedOnly }
    const log = await loadLog(query, signal).catch(() => ({ error: "failed" as const }))
    if (signal.aborted) return
    setResult(log)
    if (onExcerpt && "text" in log && log.text.trim()) {
      const title = failedSteps ? `${job.name} › ${failedSteps}` : job.name
      onExcerpt(`${title}\n${log.text}`)
    }
  })
  // Abort on removal, before the next detail can receive a late excerpt. Start only after mount settles.
  const active = useRef<AbortController>(undefined)
  useLayoutEffect(() => () => active.current?.abort(), [])
  useEffect(() => {
    const request = new AbortController()
    active.current = request
    const start = setTimeout(() => {
      if (!request.signal.aborted) void read(request.signal)
    }, 0)
    return () => clearTimeout(start)
  }, [retry])

  if (!detail.attempt) return <p className={styles.muted}>{t("detailLogError")}</p>
  return (
    <div className={styles.log}>
      <div>{failedSteps || t(failedOnly ? "detailFailedLog" : "detailJobLog")}</div>
      {!result ? (
        <p role="status">{t("detailLoadingLog")}</p>
      ) : "error" in result ? (
        <p role="status">
          {t("detailLogError")}{" "}
          <button
            type="button"
            onClick={() => {
              setResult(undefined)
              setRetry(retry + 1)
            }}
          >
            {t("retry")}
          </button>
        </p>
      ) : (
        <>
          <pre>{result.text.trim() ? result.text : t("detailEmptyLog")}</pre>
          {result.truncated && <small>{t("detailLogTruncated")}</small>}
        </>
      )}
    </div>
  )
}
