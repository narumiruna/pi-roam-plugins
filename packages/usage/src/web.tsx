import { defineFacet, Translations, uuidv7, withCancel } from "@earendil-works/pi-roam/v1"
import {
  type Command,
  command,
  ErrorLine,
  type Held,
  MonitoringIcon,
  NotAvailable,
  plugin,
  RefreshIcon,
  useAction,
  useCommand,
  useHeld,
  useMe,
  useMessages,
} from "@earendil-works/pi-roam/v1/web"
import {
  SessionParts,
  type SideCommandsProps,
  type SidePartProps,
  sidePart,
} from "@earendil-works/pi-roam/v1/web/transcript"
import { useEffect, useEffectEvent, useRef, useState } from "react"
import { usagePlugin } from "../plugin.ts"
import { messages } from "./messages.ts"
import { type Day, type Limit, Usage } from "./own.ts"
import styles from "./usage.module.css"

const usageCommand: Command = {
  id: usagePlugin.id("show"),
  title: messages.message("command"),
  searchTerms: [messages.message("title")],
  icon: MonitoringIcon,
}

export default defineFacet((_host, self) => {
  command(self, usageCommand)
  self.contribute(Translations, messages.translations)
  self.contribute(SessionParts, [
    sidePart({
      token: plugin("narumiruna.usage").sidePart<undefined>("pane"),
      title: messages.message("title"),
      icon: MonitoringIcon,
      placement: "beside",
      keepMounted: true,
      commands: UsageCommands,
      component: UsagePane,
    }),
  ])
})

function UsageCommands({ open }: SideCommandsProps<undefined>) {
  const me = useMe()
  useCommand(usageCommand, me?.kind === "person" && me.owner ? () => open() : undefined)
  return null
}

const READ = ["report"] as const

function UsagePane({ session }: SidePartProps<undefined>) {
  const me = useMe()
  const owner = me?.kind === "person" && me.owner
  const { t } = useMessages(messages)
  const [pane] = useState(() => uuidv7())
  const hold = useHeld(Usage, owner ? { session, pane } : undefined, READ)
  if (!owner) return <p>{t("owner")}</p>
  switch (hold.kind) {
    case "loading":
      return <p>{t("loading")}</p>
    case "failed":
      return <ErrorLine text={hold.error} />
    case "unavailable":
      return <NotAvailable />
    case "ready":
      return <Dashboard key={session} held={hold.held} />
  }
}

function Dashboard({ held }: { held: Held<typeof Usage, typeof READ> }) {
  const { t, locale } = useMessages(messages)
  const { report } = held.data
  const { problem, history, limits, checkedAt } = report
  const { overlap, pending, error } = useAction(held)
  const [used, setUsed] = useState(false)
  const [absolute, setAbsolute] = useState(false)
  const cancel = useRef<() => void>(undefined)
  const refresh = () =>
    overlap(async (ctx) => {
      const work = withCancel(ctx)
      cancel.current = work.cancel
      await held.plain.refresh(work.context)
    })
  const load = useEffectEvent(refresh)
  useEffect(() => {
    const start = setTimeout(() => void load(), 0)
    return () => {
      clearTimeout(start)
      cancel.current?.()
    }
  }, [])

  return (
    <section className={styles.pane} aria-label={t("title")}>
      <div className={styles.row}>
        <strong className={styles.provider}>Codex</strong>
        <div className={styles.switcher}>
          <button type="button" aria-pressed={!used} onClick={() => setUsed(false)}>
            {t("remaining")}
          </button>
          <button type="button" aria-pressed={used} onClick={() => setUsed(true)}>
            {t("used")}
          </button>
        </div>
        <button
          className={styles.refresh}
          type="button"
          title={t("refresh")}
          aria-label={t("refresh")}
          onClick={refresh}
          disabled={pending}
        >
          <RefreshIcon />
        </button>
      </div>
      {error ? (
        <ErrorLine text={error} />
      ) : problem ? (
        <p role="status">{t(problem)}</p>
      ) : (
        <>
          {Array.isArray(limits) ? (
            <Limits limits={limits} used={used} absolute={absolute} />
          ) : (
            <p role="status">{t(limits ?? "loading")}</p>
          )}
          <div className={styles.history}>
            {Array.isArray(history) ? (
              <Chart days={history} />
            ) : (
              <>
                <strong>{t("history")}</strong>
                <p role="status">
                  {t(history === "unavailable" ? "noHistory" : (history ?? "loading"))}
                </p>
              </>
            )}
          </div>
        </>
      )}
      <div className={styles.footer}>
        {checkedAt !== undefined && (
          <span title={new Date(checkedAt).toLocaleString(locale)}>
            {t(
              "updated",
              new Date(checkedAt).toLocaleTimeString(locale, {
                hour: "2-digit",
                minute: "2-digit",
              }),
            )}
          </span>
        )}
        {Array.isArray(limits) && limits.some((limit) => limit.resetAt !== undefined) && (
          <button type="button" aria-pressed={absolute} onClick={() => setAbsolute(!absolute)}>
            {t(absolute ? "absolute" : "countdown")} ⇄
          </button>
        )}
      </div>
    </section>
  )
}

export function countdown(ms: number) {
  const minutes = Math.ceil(ms / 60_000)
  const hours = Math.floor(minutes / 60)
  if (hours >= 24) return `${Math.floor(hours / 24)}d ${hours % 24}h`
  if (hours) return `${hours}h ${minutes % 60}m`
  return `${minutes}m`
}

function Limits({ limits, used, absolute }: { limits: Limit[]; used: boolean; absolute: boolean }) {
  const { t, locale } = useMessages(messages)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(timer)
  }, [])
  return (
    <div className={styles.limits}>
      {limits.map((limit) => {
        const left = Math.max(0, 100 - limit.used)
        const amount = used ? limit.used : left
        const reset = limit.resetAt
        const when =
          reset &&
          new Date(reset).toLocaleString(locale, {
            month: "short",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          })
        const label = t(limit.period)
        return (
          <div
            key={limit.period}
            className={styles.limit}
            data-level={left <= 10 ? "critical" : left <= 20 ? "low" : undefined}
          >
            <div className={styles.row}>
              <span>{label}</span>
              <strong>{amount.toLocaleString(locale, { maximumFractionDigits: 1 })}%</strong>
            </div>
            <div className={styles.track}>
              <div style={{ width: `${Math.min(100, amount)}%` }} />
            </div>
            {reset && when && (
              <time dateTime={new Date(reset).toISOString()} title={t("resets", when)}>
                {reset <= now ? t("expired") : absolute ? when : `↻ ${countdown(reset - now)}`}
              </time>
            )}
          </div>
        )
      })}
    </div>
  )
}

function Chart({ days }: { days: Day[] }) {
  const { t, locale } = useMessages(messages)
  const [date, setDate] = useState<string>()
  const known = days.filter((day) => day.turns !== null)
  const current = days.find((day) => day.date === date) ?? known.at(-1) ?? days[6]
  const max = Math.max(1, ...days.map((day) => day.turns ?? 0))
  const total = days.reduce((sum, day) => sum + (day.turns ?? 0), 0)
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" })
  const fullDate = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  })
  const count = (day: Day) => (day.turns === null ? t("missing") : t("messages", day.turns))
  return (
    <>
      <div className={styles.row}>
        <strong>{t("history")}</strong>
        <strong className={styles.total}>{total.toLocaleString(locale)}</strong>
      </div>
      <div className={styles.chart}>
        {days.map((day) => {
          const title = `${fullDate.format(new Date(day.date))} UTC · ${count(day)}`
          return (
            <button
              key={day.date}
              type="button"
              aria-pressed={current.date === day.date}
              aria-label={title}
              title={title}
              onClick={() => setDate(day.date)}
            >
              <span className={styles.column}>
                {day.turns === null ? (
                  "—"
                ) : (
                  <span className={styles.bar} style={{ height: `${(day.turns / max) * 100}%` }} />
                )}
              </span>
              <span>{weekday.format(new Date(day.date))}</span>
            </button>
          )
        })}
      </div>
      <div className={styles.row} aria-live="polite">
        <span>{fullDate.format(new Date(current.date))} · UTC</span>
        <strong>{count(current)}</strong>
      </div>
      {known.length !== days.length && <p>{t("partial", known.length)}</p>}
    </>
  )
}
