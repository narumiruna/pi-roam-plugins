import { Button, Checkbox, IconButton, Search } from "@earendil-works/elanor-react"
import { ErrorLine, RefreshIcon, useMessages } from "@earendil-works/pi-roam/v1/web"
import { type KeyboardEvent, useId, useLayoutEffect, useReducer, useRef, useState } from "react"
import { messages } from "./messages.ts"
import { type Message, roles } from "./own.ts"
import {
  type Change,
  change,
  checked,
  type Item,
  indexPreview,
  initial,
  isTool,
  missingQuestions,
  search,
  type Turn,
} from "./selection.ts"
import styles from "./share.module.css"

type Props = {
  messagesToShare: Message[]
  refresh: () => void
  publish: (selected: Message[]) => Promise<void>
  pending: boolean
  error?: string
}

type Edit = (items: Item[], kind: Change) => void

// Each refresh mounts a fresh picker. Only the selection changes, never the underlying preview.
export function Picker({ messagesToShare, refresh, publish, pending, error }: Props) {
  const { t } = useMessages(messages)
  const [{ items, turns }] = useState(() => indexPreview(messagesToShare))
  const [{ selected, past, future }, dispatch] = useReducer(change, items, initial)
  const [review, setReview] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [selectedView, setSelectedView] = useState(true)
  const [searchSelected, setSearchSelected] = useState(false)
  const [query, setQuery] = useState("")
  const [inspect, setInspect] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const scroll = useRef(0)
  const header = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    header.current?.focus({ preventScroll: true })
    if (!review && list.current) list.current.scrollTop = scroll.current
  }, [review])
  const picked = items.filter((item) => selected.has(item))
  const flagged = picked.filter((item) => item.sensitive)
  const missing = missingQuestions(turns, selected)
  const searching = !!query.trim()
  const inspecting = inspect && flagged.length > 0
  const onlySelected = inspecting || (searching ? searchSelected : selectedView)
  const matches = searching ? search(items, query) : items
  const filtered = new Set(
    inspecting ? flagged : onlySelected ? matches.filter((item) => selected.has(item)) : matches,
  )
  const groups = roles.map((role) => {
    const group = items.filter((item) => item.message.role === role)
    return { role, group, ...checked(group, selected) }
  })

  function edit(group: Item[], kind: Change) {
    dispatch({ items: group, kind })
    if (inspect) setInspect(false)
    if (kind === "remove" && checked(group, selected).count === selected.size) {
      setSelectedView(false)
      setSearchSelected(false)
    }
  }

  function filter(text: string, pickedOnly: boolean, risks = false) {
    setQuery(text)
    if (text.trim()) setSearchSelected(pickedOnly)
    else setSelectedView(pickedOnly)
    setInspect(risks)
    if (list.current) list.current.scrollTop = 0
  }

  function searchFor(text: string) {
    filter(text, text.trim() ? searching && searchSelected : selectedView)
  }

  function pickTurns(n: number) {
    edit(
      turns
        .filter((turn) => turn.dialogue.length)
        .slice(-n)
        .flatMap((turn) => turn.dialogue),
      "replace",
    )
    filter("", true)
  }

  function keys(event: KeyboardEvent) {
    if (pending || event.nativeEvent.isComposing) return
    if (event.key === "Escape" && (review || query)) {
      event.preventDefault()
      event.stopPropagation()
      if (review) setReview(false)
      else searchFor("")
      return
    }
    if (event.target === input.current) return
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
      event.preventDefault()
      history(event.shiftKey ? "redo" : "undo")
    } else if (!review && event.key === "/") {
      event.preventDefault()
      input.current?.focus()
    }
  }

  function history(action: "undo" | "redo") {
    setInspect(false)
    dispatch(action)
  }

  const undo = (
    <button type="button" disabled={!past.length || pending} onClick={() => history("undo")}>
      ↶ {t("undo")}
    </button>
  )
  const fixes = (flagged.length > 0 || missing.length > 0) && (
    <div className={styles.controls}>
      {flagged.length > 0 && (
        <>
          <span className={styles.warning}>{t("risk", flagged.length)}</span>
          {!review && (
            <button type="button" onClick={() => filter("", true, !inspect)}>
              {t(inspect ? "back" : "inspect")}
            </button>
          )}
          <button type="button" disabled={pending} onClick={() => edit(flagged, "remove")}>
            {t("exclude")}
          </button>
        </>
      )}
      {missing.length > 0 && (
        <button type="button" disabled={pending} onClick={() => edit(missing, "add")}>
          {t("restore", missing.length)}
        </button>
      )}
    </div>
  )

  return (
    <section className={styles.pane} onKeyDown={keys} aria-label={t("title")}>
      {review ? (
        <>
          <div className={styles.actions}>
            <Button
              ref={header}
              hierarchy="secondary"
              disabled={pending}
              onClick={() => setReview(false)}
            >
              {t("back")}
            </Button>
            <div className={styles.controls}>{undo}</div>
            <Button
              pending={pending}
              disabled={!picked.length || pending}
              onClick={() => publish(picked.map((item) => item.message))}
            >
              {t("publish")} ({picked.length})
            </Button>
          </div>
          <strong>{groups.map(({ role, count }) => `${t(role)} ${count}`).join(" · ")}</strong>
          <div className={styles.note}>{t("review")}</div>
          {fixes}
          <ErrorLine text={error} />
          <ReaderRows picked={picked} pending={pending} edit={edit} />
        </>
      ) : (
        <>
          <div className={styles.actions}>
            <IconButton
              ref={header}
              aria-label={t("refresh")}
              title={t("refreshTitle")}
              onClick={refresh}
            >
              <RefreshIcon />
            </IconButton>
            <Button
              density="compact"
              hierarchy="tertiary"
              onClick={() => {
                pickTurns(turns.length)
                setCollapsed(false)
              }}
            >
              {t("reset")}
            </Button>
            <Button
              density="compact"
              disabled={!picked.length}
              onClick={() => {
                scroll.current = list.current?.scrollTop ?? 0
                setReview(true)
              }}
            >
              {t("preview")} {picked.length} / {items.length}
            </Button>
          </div>
          <div className={styles.controls}>
            <button type="button" onClick={() => edit(items, "add")}>
              {t("selectAll")}
            </button>
            <button type="button" onClick={() => edit(items, "remove")}>
              {t("clearAll")}
            </button>
            {undo}
            <button type="button" disabled={!future.length} onClick={() => history("redo")}>
              ↷ {t("redo")}
            </button>
            <button
              type="button"
              aria-expanded={!collapsed}
              onClick={() => setCollapsed(!collapsed)}
            >
              {t(collapsed ? "expand" : "collapse")}
            </button>
          </div>
          {!collapsed && (
            <div className={styles.types}>
              {groups.map(({ role, group, count, state }) => (
                <button
                  key={role}
                  type="button"
                  aria-pressed={state}
                  disabled={!group.length}
                  onClick={() => edit(group, state === true ? "remove" : "add")}
                >
                  <span aria-hidden="true">{state === "mixed" ? "− " : state ? "✓ " : ""}</span>
                  {t(role)} {count}
                </button>
              ))}
            </div>
          )}
          <Search
            ref={input}
            density="compact"
            aria-label={t("query")}
            placeholder={t("query")}
            value={query}
            onChange={(event) => searchFor(event.currentTarget.value)}
            endAdornment={
              query && (
                <button
                  type="button"
                  className={styles.clear}
                  aria-label={t("clearSearch")}
                  onClick={() => {
                    searchFor("")
                    input.current?.focus()
                  }}
                >
                  ×
                </button>
              )
            }
          />
          <div className={styles.controls}>
            <button type="button" aria-pressed={!onlySelected} onClick={() => filter(query, false)}>
              {t("all")} {items.length}
            </button>
            <button type="button" aria-pressed={onlySelected} onClick={() => filter(query, true)}>
              {t("selected")} {picked.length}
            </button>
            <select
              aria-label={t("recent")}
              value=""
              disabled={!turns.some((turn) => turn.dialogue.length)}
              onChange={(event) => pickTurns(Number(event.currentTarget.value))}
            >
              <option value="" disabled>
                {t("recent")}
              </option>
              <option value="1">{t("last")}</option>
              <option value="3">{t("three")}</option>
              <option value="0">{t("dialogue")}</option>
            </select>
          </div>
          {searching && <MatchActions matches={matches} selected={selected} edit={edit} />}
          <div className={styles.list} ref={list} key="picker">
            {turns.map((turn) => (
              <TurnRow
                key={turn.number}
                turn={turn}
                visible={filtered}
                selected={selected}
                edit={edit}
                expand={searching || inspecting}
              />
            ))}
            {!filtered.size && (
              <div className={styles.controls}>
                {t("noMatches")}
                <button type="button" onClick={() => filter("", false)}>
                  {t("showAll")}
                </button>
              </div>
            )}
          </div>
          {fixes ||
            (!searching && (
              <div className={styles.note}>
                {t(picked.some(isTool) ? "toolHint" : "defaultHint")}
              </div>
            ))}
        </>
      )}
    </section>
  )
}

function ReaderRows({ picked, pending, edit }: { picked: Item[]; pending: boolean; edit: Edit }) {
  const { t } = useMessages(messages)
  return (
    <div className={styles.list}>
      {!picked.length && <div className={styles.note}>{t("emptyReview")}</div>}
      {picked.map((item) => (
        <article className={styles.message} key={item.message.id}>
          <div className={styles.controls}>
            <strong>
              {t(item.message.role)} · #{item.number}
            </strong>
            {item.sensitive && <span className={styles.warning}>{t("flagged")}</span>}
            <button type="button" disabled={pending} onClick={() => edit([item], "remove")}>
              {t("remove")}
            </button>
          </div>
          <div className={styles.text} dir="auto">
            {item.message.text}
          </div>
        </article>
      ))}
    </div>
  )
}

function MatchActions({
  matches,
  selected,
  edit,
}: {
  matches: Item[]
  selected: Set<Item>
  edit: Edit
}) {
  const { t } = useMessages(messages)
  const { count } = checked(matches, selected)
  return (
    <>
      <div className={styles.controls}>
        <button
          type="button"
          disabled={count === matches.length}
          onClick={() => edit(matches, "add")}
        >
          {t("addMatches")}
        </button>
        <button type="button" disabled={!count} onClick={() => edit(matches, "remove")}>
          {t("removeMatches")}
        </button>
        <button type="button" disabled={!matches.length} onClick={() => edit(matches, "replace")}>
          {t("onlyMatches")}
        </button>
      </div>
      <div className={styles.note}>{t("results", matches.length, selected.size - count)}</div>
    </>
  )
}

function TurnRow({
  turn,
  visible,
  selected,
  edit,
  expand,
}: {
  turn: Turn
  visible: Set<Item>
  selected: Set<Item>
  edit: Edit
  expand: boolean
}) {
  const { t } = useMessages(messages)
  const items = turn.items.filter((item) => visible.has(item))
  if (!items.length) return null
  const { state, count } = checked(turn.dialogue, selected)
  const rows = []
  for (let i = 0; i < items.length; ) {
    const item = items[i]
    if (!isTool(item)) {
      rows.push(<MessageRow key={item.number} item={item} selected={selected} edit={edit} />)
      i++
      continue
    }
    const start = i
    while (i < items.length && isTool(items[i])) i++
    const tools = items.slice(start, i)
    const expanded = expand || tools.length === items.length
    rows.push(
      <ToolGroup
        key={`${item.number}:${expanded}`}
        tools={tools}
        selected={selected}
        edit={edit}
        expanded={expanded}
      />,
    )
  }
  return (
    <article className={styles.turn}>
      {turn.dialogue.length > 0 && (
        <div className={styles.controls}>
          <Check
            label={`${t("turn", turn.number)} ${count}/${turn.dialogue.length}`}
            state={state}
            onChange={() => edit(turn.dialogue, state === true ? "remove" : "add")}
          />
          <span className={styles.number}>
            #{turn.items[0].number} – #{turn.items.at(-1)?.number}
          </span>
          {state === "mixed" && (
            <button type="button" onClick={() => edit(turn.dialogue, "add")}>
              {t("complete")}
            </button>
          )}
        </div>
      )}
      {rows}
    </article>
  )
}

// Avoid mounting hundreds of checkboxes and full results behind closed disclosures.
function ToolGroup({
  tools,
  selected,
  edit,
  expanded,
}: {
  tools: Item[]
  selected: Set<Item>
  edit: Edit
  expanded: boolean
}) {
  const { t } = useMessages(messages)
  const [open, setOpen] = useState(expanded)
  return (
    <details
      className={styles.tools}
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        {t("tools")} {checked(tools, selected).count}/{tools.length}
      </summary>
      {open &&
        tools.map((tool) => (
          <MessageRow key={tool.number} item={tool} selected={selected} edit={edit} />
        ))}
    </details>
  )
}

function MessageRow({ item, selected, edit }: { item: Item; selected: Set<Item>; edit: Edit }) {
  const { t } = useMessages(messages)
  return (
    <div className={styles.message}>
      <div className={styles.line}>
        <Check
          label={t(item.message.role)}
          state={selected.has(item)}
          onChange={(on) => edit([item], on ? "add" : "remove")}
        />
        {item.sensitive && <span className={styles.warning}>{t("flagged")}</span>}
        <span className={styles.number}>#{item.number}</span>
      </div>
      <div className={styles.text} dir="auto">
        {item.message.text}
      </div>
    </div>
  )
}

function Check({
  label,
  state,
  onChange,
}: {
  label: string
  state: boolean | "mixed"
  onChange: (on: boolean) => void
}) {
  const id = useId()
  return (
    <label className={styles.label} htmlFor={id}>
      <Checkbox.Root
        id={id}
        checked={state === true}
        indeterminate={state === "mixed"}
        onCheckedChange={onChange}
      >
        <Checkbox.Indicator />
      </Checkbox.Root>
      {label}
    </label>
  )
}
