import {
  CloseIcon,
  CodeIcon,
  ComputerIcon,
  DrawIcon,
  HistoryIcon,
  KeyboardIcon,
  PublicIcon,
  RefreshIcon,
  useMessages,
} from "@earendil-works/pi-roam/v1/web"
import { useRef, useState } from "react"
import { Library, type LibraryView } from "./library.tsx"
import { messages } from "./messages.ts"
import { Keyboard, Navigation, Responsive } from "./navigation.tsx"
import styles from "./pane.module.css"
import type { Annotation, BrowserState, Command, Panel } from "./protocol.ts"
import { bounds, Screen } from "./screen.tsx"
import { type Run, useBrowser } from "./use-browser.ts"

type BrowserProps = {
  run: Run
  send: (annotations: Annotation[], message: string) => Promise<void>
}
type Note = { id: number; tab: string; annotation: Annotation; label?: string }
type Tool = "annotate" | "keyboard" | "elements" | Panel | LibraryView

function Pin({
  note,
  index,
  state,
  edit,
  selected,
}: {
  note: Note
  index: number
  state: BrowserState
  edit: () => void
  selected: boolean
}) {
  const { t } = useMessages(messages)
  const { region, scroll, url, viewport, comment } = note.annotation
  if (
    note.tab !== state.active ||
    state.tabs.find((tab) => tab.id === state.active)?.url.split(/[?#]/)[0] !== url ||
    viewport.width !== state.viewport.width ||
    viewport.height !== state.viewport.height
  )
    return null
  const x = region.x + (scroll?.x ?? 0) - (state.scroll?.x ?? 0)
  const y = region.y + (scroll?.y ?? 0) - (state.scroll?.y ?? 0)
  return (
    <div
      className={styles.anchor}
      data-selected={selected}
      style={bounds({ ...region, x, y }, viewport)}
    >
      <button type="button" title={comment} aria-label={t("edit", index)} onClick={edit}>
        {index}
      </button>
    </div>
  )
}

export function BrowserPane({ run, send }: BrowserProps) {
  const { t } = useMessages(messages)
  const {
    pane,
    pendingSize,
    state,
    installation,
    canInstall,
    act,
    error,
    setError,
    connectionError,
  } = useBrowser(run)
  const [tool, setTool] = useState<Tool>()
  const [output, setOutput] = useState<{ tab: string; tool: Tool; text: string }>()
  const active = state?.active ?? ""
  const display = output && output.tab === active && output.tool === tool ? output.text : ""
  const [responsive, setResponsive] = useState(false)
  const [notes, setNotes] = useState<Note[]>([])
  const [draft, setDraft] = useState<Note>()
  const [message, setMessage] = useState("")
  const [sending, setSending] = useState(false)
  const serial = useRef(0)
  const dev = tool === "console" || tool === "errors" || tool === "network" || tool === "elements"
  const showNotes = tool === "annotate"
  const library = tool === "history" || tool === "favorites"
  const editing = draft && notes.some((note) => note.id === draft.id)
  const annotationMode = sending || editing ? "locked" : "annotate"
  const paused = state?.control === "paused"
  const size = state && `${state.viewport.width} × ${state.viewport.height}`
  function open(next?: Tool) {
    serial.current++
    setTool(next)
    setOutput(undefined)
    if (next === "console" || next === "errors" || next === "network") {
      act({ action: "diagnostics", panel: next }, (reply) =>
        setOutput({
          tab: active,
          tool: next,
          text: Array.isArray(reply.result) ? reply.result.join("\n") : "",
        }),
      )
    }
  }
  function interact(command: Command) {
    const request = command.action === "annotate" ? ++serial.current : undefined
    act(command, (reply) => {
      if (command.action === "inspect")
        setOutput({ tab: active, tool: "elements", text: String(reply.result) })
      if (reply.annotation && request === serial.current) {
        // Keep the form mounted when the user picks a different target for a new comment.
        const note = {
          id: draft?.id ?? request,
          tab: active,
          annotation: reply.annotation,
          label: reply.target?.label,
        }
        setDraft((current) => (current === draft ? note : current))
      }
    })
  }
  async function submit() {
    setSending(true)
    try {
      await send(
        notes.map((n) => n.annotation),
        message.trim(),
      )
      setNotes([])
      setMessage("")
      open()
    } catch (reason) {
      setError(String(reason))
    } finally {
      setSending(false)
    }
  }
  const pins = draft && !editing ? [...notes, draft] : notes
  return (
    <div
      className={styles.pane}
      ref={pane}
      onKeyDownCapture={(event) => {
        if (event.key !== "Escape" || (!library && (!showNotes || draft || sending))) return
        event.preventDefault()
        event.stopPropagation()
        open()
      }}
    >
      {error && (
        <div className={styles.error} role="alert">
          {error}
          <button type="button" aria-label={t("dismiss")} onClick={() => setError("")}>
            <CloseIcon />
          </button>
        </div>
      )}
      {!state ? (
        <div className={styles.empty}>
          <ComputerIcon size={28} />
          <span>{connectionError || installation || t("starting")}</span>
          {installation && !canInstall && <span>{t("askOwner")}</span>}
          {installation && canInstall && (
            <button
              className={styles.primary}
              type="button"
              disabled={installation.startsWith("Downloading")}
              onClick={() => act({ action: "install" })}
            >
              {t("install")}
            </button>
          )}
        </div>
      ) : (
        <>
          <Navigation key={`nav-${state.active}`} state={state} act={act} onError={setError} />
          <div className={`${styles.row} ${styles.tools}`}>
            <button
              type="button"
              title={t("responsive")}
              disabled={!active}
              aria-label={t("responsive")}
              aria-pressed={responsive}
              onClick={() => setResponsive(!responsive)}
            >
              <ComputerIcon size={16} />
              {size}
            </button>
            <button
              type="button"
              aria-label={t("annotate")}
              disabled={!active && !notes.length && !draft}
              aria-pressed={showNotes}
              onClick={() => open(showNotes ? undefined : "annotate")}
            >
              <DrawIcon size={16} />
              {t("annotate")}
              {notes.length > 0 && ` (${notes.length})`}
            </button>
            <button
              type="button"
              title={t("devTools")}
              disabled={!active}
              aria-label={t("devTools")}
              aria-pressed={dev}
              onClick={() => open(dev ? undefined : "console")}
            >
              <CodeIcon />
            </button>
            <button
              type="button"
              title={t("keyboard")}
              disabled={!active}
              aria-label={t("keyboard")}
              aria-pressed={tool === "keyboard"}
              onClick={() => open(tool === "keyboard" ? undefined : "keyboard")}
            >
              <KeyboardIcon size={17} />
            </button>
            <button
              type="button"
              title={t("history")}
              aria-label={t("history")}
              aria-pressed={tool === "history"}
              onClick={() => open(tool === "history" ? undefined : "history")}
            >
              <HistoryIcon size={17} />
            </button>
            <button
              type="button"
              aria-pressed={tool === "favorites"}
              onClick={() => open(tool === "favorites" ? undefined : "favorites")}
            >
              {t("favorites")}
            </button>
          </div>
          {library && (
            <Library
              key={tool}
              view={tool}
              open={(url) => {
                act({ action: "new", url })
                open()
              }}
            />
          )}
          {active && responsive && <Responsive key={size} state={state} act={act} />}
          {active && tool === "keyboard" && <Keyboard key={`input-${active}`} act={act} />}
          {state.frame && state.active ? (
            <Screen
              key={state.active}
              hover={state.control !== "agent"}
              frame={state.frame}
              viewport={state.viewport}
              pendingSize={state.fitPane && !showNotes ? pendingSize : undefined}
              mode={showNotes ? annotationMode : tool === "elements" ? "inspect" : undefined}
              preview={async (point) => (await run({ action: "preview", ...point }, active)).target}
              action={interact}
            >
              {showNotes &&
                pins.map((note, i) => (
                  <Pin
                    key={note.id}
                    note={note}
                    state={state}
                    selected={note.id === draft?.id}
                    index={i + 1}
                    edit={() => {
                      if (!sending && !draft) setDraft(note)
                    }}
                  />
                ))}
            </Screen>
          ) : (
            <div className={styles.empty}>
              {state.active ? (
                t("waiting")
              ) : (
                <>
                  <PublicIcon size={32} />
                  <strong>{t("browse")}</strong>
                  <span>{t("openHint")}</span>
                  <span>{t("clearHint")}</span>
                </>
              )}
            </div>
          )}
          {active && dev && (
            <div className={styles.panel}>
              <div className={styles.row}>
                {(["console", "network", "errors", "elements"] as const).map((name) => (
                  <button
                    type="button"
                    key={name}
                    aria-pressed={tool === name}
                    onClick={() => open(name)}
                  >
                    {t(name)}
                  </button>
                ))}
                {tool !== "elements" && (
                  <button type="button" aria-label={t("refresh")} onClick={() => open(tool)}>
                    <RefreshIcon size={16} />
                  </button>
                )}
              </div>
              <pre>{display || (tool === "elements" ? t("inspectHint") : t("refreshHint"))}</pre>
            </div>
          )}
          {showNotes && (
            <div className={styles.panel}>
              {draft ? (
                <form
                  key={draft.id}
                  className={styles.row}
                  onSubmit={(event) => {
                    event.preventDefault()
                    const comment = String(
                      new window.FormData(event.currentTarget).get("comment"),
                    ).trim()
                    if (!comment) return
                    const saved = { ...draft, annotation: { ...draft.annotation, comment } }
                    setNotes(pins.map((n) => (n.id === draft.id ? saved : n)))
                    setDraft(undefined)
                  }}
                >
                  <div className={styles.preview}>
                    <img
                      alt={t("selected")}
                      src={`data:image/jpeg;base64,${draft.annotation.screenshot}`}
                    />
                    {draft.label && <code title={draft.label}>{draft.label}</code>}
                  </div>
                  <textarea
                    name="comment"
                    required
                    aria-label={t("comment")}
                    placeholder={t("commentHint")}
                    defaultValue={draft.annotation.comment}
                  />
                  <button type="button" onClick={() => setDraft(undefined)}>
                    {t("cancel")}
                  </button>
                  <button className={styles.primary} type="submit">
                    {t("save")}
                  </button>
                </form>
              ) : (
                <>
                  <p>{t("annotateHint")}</p>
                  {notes.map((n, i) => (
                    <div key={n.id} className={styles.note}>
                      <button
                        type="button"
                        title={n.annotation.url}
                        disabled={sending}
                        onClick={() => setDraft(n)}
                      >
                        {i + 1}. {n.annotation.comment}
                      </button>
                      <button
                        type="button"
                        disabled={sending}
                        aria-label={t("remove", i + 1)}
                        onClick={() => setNotes(notes.filter((item) => item !== n))}
                      >
                        <CloseIcon size={16} />
                      </button>
                    </div>
                  ))}
                  {notes.length > 0 && (
                    <div className={styles.row}>
                      <textarea
                        aria-label={t("message")}
                        placeholder={t("messageHint")}
                        value={message}
                        disabled={sending}
                        onChange={(e) => setMessage(e.target.value)}
                      />
                      <button
                        type="button"
                        className={styles.primary}
                        disabled={sending}
                        onClick={submit}
                      >
                        {t("send")}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
          <div className={styles.status} data-control={state.control}>
            <span>
              {paused ? t("paused") : state.control === "agent" ? t("working") : t("shared")}
            </span>
            {paused ? (
              <button
                type="button"
                className={styles.primary}
                onClick={() => act({ action: "resume" })}
              >
                {t("resume")}
              </button>
            ) : (
              <button type="button" onClick={() => act({ action: "pause" })}>
                {t("pause")}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  )
}
