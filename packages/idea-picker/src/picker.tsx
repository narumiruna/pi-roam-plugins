import { Button, Tabs, TextArea } from "@earendil-works/elanor-react"
import {
  bool,
  nul,
  obj,
  type Static,
  sessionOf,
  str,
  union,
  uuidv7,
} from "@earendil-works/pi-roam/v1"
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions"
import {
  ArrowBackIcon,
  CheckIcon,
  ErrorLine,
  HistoryIcon,
  NotAvailable,
  plugin,
  RefreshIcon,
  type ThingViewProps,
  useAction,
  useHeld,
  useMessages,
  usePageSlot,
} from "@earendil-works/pi-roam/v1/web"
import { useId, useLayoutEffect, useRef, useState } from "react"
import { ideaPickerPlugin } from "../plugin.ts"
import type { PickerKind } from "./contract.ts"
import { messages } from "./messages.ts"
import { type Decision, Decisions, decisionFor, type Group, replyText, toggle } from "./model.ts"
import styles from "./picker.module.css"

export const PICKER_READ = ["groups", "session", "conversation"] as const
type Props = ThingViewProps<typeof PickerKind, typeof PICKER_READ>

const web = plugin(ideaPickerPlugin.name)
const Drafts = web.pageSlot<Decisions>("drafts", {
  initial: [],
  stored: { version: 1, schema: Decisions, evict: "last" },
})
// A failed or interrupted reply can be retried with its original id, even after a reload.
const Attempt = union([obj({ text: str(), requestId: str(), sent: bool() }), nul()])
const LastReply = web.pageSlot<Static<typeof Attempt>>("reply", {
  initial: null,
  stored: { version: 1, schema: Attempt },
})

export function Picker(props: Props) {
  const { thing, held } = props
  const { groups, session, conversation } = held.data
  const { t } = useMessages(messages)
  const [drafts, setDrafts] = usePageSlot(Drafts, thing)
  const [active, setActive] = useState(groups[0]?.id)
  const [review, setReview] = useState<string>()
  const group = groups.find((g) => g.id === active) ?? groups[0]
  if (!group) return <NotAvailable />

  // A new round (or an edit in another pane) requires a fresh review before confirming.
  const snapshot = () => JSON.stringify([session, conversation, groups, drafts])
  if (review && review === snapshot()) {
    return (
      <Review
        {...props}
        text={replyText(thing, groups, drafts, t)}
        back={() => setReview(undefined)}
      />
    )
  }
  const decisions = groups.map((g) => decisionFor(g, drafts))
  const canReview = decisions.some((d) => d.regenerate || d.selected.length > 0)
  const draft = decisionFor(group, drafts)
  const selected = group.options.filter((o) => draft.selected.includes(o.id))
  function change(next: Decision) {
    setReview(undefined)
    setDrafts(decisions.map((d) => (d.group === next.group ? next : d)))
  }
  return (
    <Tabs.Root
      className={styles.pane}
      value={group.id}
      onValueChange={(id) => setActive(String(id))}
    >
      <Tabs.List className={styles.tabs} aria-label={t("title")}>
        {groups.map((g, index) => (
          <Tabs.Tab className={styles.tab} key={g.id} value={g.id}>
            <small aria-hidden>{String(index + 1).padStart(2, "0")}</small>
            {g.name}
          </Tabs.Tab>
        ))}
        <small aria-hidden>{t("title")}</small>
      </Tabs.List>
      {review && (
        <p className={styles.changed} role="status">
          {t("changed")}
        </p>
      )}
      <Tabs.Panel key={group.id} value={group.id} className={styles.inside}>
        <Options group={group} draft={draft} change={change} />
      </Tabs.Panel>
      <footer className={styles.footer}>
        <div aria-live="polite">
          <small>{t("choice")}</small>
          <div className={selected.length ? styles.result : undefined}>
            {draft.regenerate
              ? t("regenerate")
              : selected.map((o) => `${o.id} · ${o.name}`).join(", ") || t("undecided")}
          </div>
        </div>
        <Button
          disabled={!canReview}
          onClick={() => setReview(snapshot())}
          iconEnd={<ArrowBackIcon className={styles.forward} />}
        >
          {t("review")}
        </Button>
      </footer>
    </Tabs.Root>
  )
}

function Options({
  group,
  draft,
  change,
}: {
  group: Group
  draft: Decision
  change: (next: Decision) => void
}) {
  const { t } = useMessages(messages)
  const name = useId()
  const single = group.mode === "single"
  return (
    <>
      <div className={styles.heading}>
        <h2>{group.question}</h2>
        <small>{t(group.mode)}</small>
      </div>
      <p>{t(single ? "singleHint" : "multipleHint")}</p>
      {group.options.map((option, index) => (
        <label className={styles.card} key={option.id}>
          <input
            type={single ? "radio" : "checkbox"}
            name={name}
            aria-label={`${option.id} ${option.name}`}
            aria-describedby={`${name}-${index}`}
            checked={draft.selected.includes(option.id)}
            onChange={() => change(toggle(group, draft, option.id))}
          />
          <span className={styles.mark}>
            <CheckIcon />
          </span>
          <span className={styles.body} id={`${name}-${index}`}>
            <span className={styles.headline}>
              <span aria-hidden>{option.id}</span>
              <strong aria-hidden>{option.name}</strong>
              {index === 0 && <span className={styles.tag}>{t("recommended")}</span>}
              <span className={styles.score}>
                {option.score}
                <small>/100</small>
              </span>
            </span>
            <span className={styles.line}>
              <small>{t("benefit")}</small>
              {option.benefit}
            </span>
            <span className={styles.line}>
              <small>{t("tradeoff")}</small>
              {option.tradeoff}
            </span>
          </span>
        </label>
      ))}
      <div className={styles.actions}>
        <Button
          hierarchy="tertiary"
          iconStart={<HistoryIcon />}
          onClick={() => change(decisionFor(group, []))}
        >
          {t("defer")}
        </Button>
        <Button
          hierarchy="tertiary"
          iconStart={<RefreshIcon />}
          aria-pressed={draft.regenerate}
          onClick={() => change({ ...decisionFor(group, []), regenerate: !draft.regenerate })}
        >
          {t("regenerate")}
        </Button>
      </div>
      {draft.regenerate && (
        <TextArea
          value={draft.feedback}
          maxLength={500}
          rows={3}
          aria-label={t("feedback")}
          placeholder={t("feedback")}
          onChange={(e) => change({ ...draft, feedback: e.currentTarget.value })}
        />
      )}
    </>
  )
}

function Review({
  thing,
  workspace,
  held,
  text,
  back,
}: Props & { text: string; back: () => void }) {
  const { t } = useMessages(messages)
  const { session, conversation } = held.data
  const original = sessionOf(workspace) === session
  const feed = useHeld(
    AgentConversation,
    original ? { session, conversation } : undefined,
    [] as const,
  )
  const sender = original && feed.kind === "ready" ? feed.held.can.send : undefined
  const action = useAction(sender)
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => heading.current?.focus(), [])
  const [last, setLast] = usePageSlot(LastReply, thing)
  const attempt = last?.text === text ? last : undefined
  const unavailable = !original || feed.kind === "unavailable" || (feed.kind === "ready" && !sender)
  const error = unavailable ? t("unavailable") : feed.kind === "failed" ? feed.error : action.error

  async function confirm() {
    if (!sender || attempt?.sent) return
    const requestId = attempt?.requestId ?? uuidv7()
    const result = await action.run((ctx) => {
      setLast({ text, requestId, sent: false })
      return sender.submit({ parts: [text], whenBusy: "followUp", to: "agent", requestId }, ctx)
    })
    if (result.kind === "done")
      setLast((prev) => (prev?.requestId === requestId ? { ...prev, sent: true } : prev))
  }

  return (
    <section className={styles.pane} aria-label={t("summary")}>
      <div className={styles.inside}>
        <div className={styles.heading}>
          <h2 tabIndex={-1} ref={heading}>
            {t("summary")}
          </h2>
          <Button
            hierarchy="tertiary"
            iconStart={<ArrowBackIcon />}
            disabled={action.pending}
            onClick={back}
          >
            {t("back")}
          </Button>
        </div>
        <p>{t("notice")}</p>
        <pre data-selectable>{text}</pre>
        {attempt?.sent ? (
          <p role="status">{t("sent")}</p>
        ) : (
          <>
            <Button disabled={!sender} pending={action.pending} onClick={confirm}>
              {t("send")}
            </Button>
            <ErrorLine text={error} />
          </>
        )}
      </div>
    </section>
  )
}
