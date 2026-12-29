import {
  AddIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  RefreshIcon,
  useMessages,
} from "@earendil-works/pi-roam/v1/web"
import { useState } from "react"
import { FavoriteButton, useHistory } from "./library.tsx"
import { messages } from "./messages.ts"
import styles from "./pane.module.css"
import type { BrowserState, Command, Reply } from "./protocol.ts"

type Action = (command: Command, done?: (reply: Reply) => void) => void

function target(value: string) {
  if (/^[a-z][a-z0-9+.-]*:(?!\d+(?:[/?#]|$))/i.test(value)) return value
  return /^(localhost|127\.0\.0\.1|\[::1\])(?:[:/?#]|$)/i.test(value)
    ? `http://${value}`
    : `https://${value}`
}

export function Navigation({
  state,
  act,
  onError,
}: {
  state: BrowserState
  act: Action
  onError: (message: string) => void
}) {
  const { t } = useMessages(messages)
  const tab = state.tabs.find((item) => item.id === state.active)
  const [draft, setDraft] = useState<string>()
  useHistory(tab?.url ?? "", tab?.title ?? "", state.control === "paused")
  return (
    <>
      {tab && (
        <div className={styles.tabs}>
          {state.tabs.map((item) => (
            <div key={item.id} data-active={item.id === state.active}>
              <button
                type="button"
                title={item.url}
                aria-current={item.id === state.active}
                onClick={() => act({ action: "switch", tab: item.id })}
              >
                {item.title || (item.url === "about:blank" ? t("newTab") : item.url)}
              </button>
              <button
                type="button"
                title={state.tabs.length === 1 ? t("closeLast") : t("closeTab")}
                aria-label={item.title ? t("closeNamed", item.title) : t("closeTab")}
                onClick={() => act({ action: "close", tab: item.id })}
              >
                <CloseIcon size={14} />
              </button>
            </div>
          ))}
          <button
            type="button"
            title={t("newTab")}
            aria-label={t("newTab")}
            onClick={() => act({ action: "new" })}
          >
            <AddIcon />
          </button>
        </div>
      )}
      <form
        className={styles.bar}
        onSubmit={(e) => {
          e.preventDefault()
          const url = draft?.trim()
          if (url)
            act({ action: tab ? "navigate" : "new", url: target(url) }, () =>
              setDraft((current) => (current === draft ? undefined : current)),
            )
        }}
      >
        <button
          type="button"
          disabled={!tab}
          title={t("back")}
          aria-label={t("back")}
          onClick={() => act({ action: "back" })}
        >
          <ChevronLeftIcon />
        </button>
        <button
          type="button"
          disabled={!tab}
          title={t("forward")}
          aria-label={t("forward")}
          onClick={() => act({ action: "forward" })}
        >
          <ChevronRightIcon />
        </button>
        <button
          type="button"
          disabled={!tab}
          title={t("reload")}
          aria-label={t("reload")}
          onClick={() => act({ action: "reload" })}
        >
          <RefreshIcon size={17} />
        </button>
        <input
          aria-label={t("address")}
          placeholder={t("addressHint")}
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          inputMode="url"
          value={draft ?? (tab?.url === "about:blank" ? "" : (tab?.url ?? ""))}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setDraft(undefined)
              e.currentTarget.blur()
            }
          }}
        />
        {tab && <FavoriteButton address={tab.url} title={tab.title} onError={onError} />}
        <button
          type="submit"
          disabled={!draft?.trim()}
          className={draft?.trim() ? styles.primary : undefined}
        >
          {t("go")}
        </button>
      </form>
    </>
  )
}

const presets = [
  ["desktop", 1280, 800],
  ["tablet", 768, 1024],
  ["mobile", 390, 844],
] as const
export function Responsive({ state, act }: { state: BrowserState; act: Action }) {
  const { t } = useMessages(messages)
  const { width, height } = state.viewport
  return (
    <form
      className={styles.row}
      onSubmit={(event) => {
        event.preventDefault()
        const data = new window.FormData(event.currentTarget)
        act({
          action: "resize",
          width: Number(data.get("width")),
          height: Number(data.get("height")),
        })
      }}
    >
      <button type="button" aria-pressed={state.fitPane} onClick={() => act({ action: "fit" })}>
        {t("fit")}
      </button>
      {presets.map(([name, w, h]) => (
        <button
          type="button"
          key={name}
          aria-pressed={!state.fitPane && width === w && height === h}
          onClick={() => act({ action: "resize", width: w, height: h })}
        >
          {t(name)}
        </button>
      ))}
      <input
        type="number"
        min="100"
        max="4096"
        required
        aria-label={t("width")}
        name="width"
        defaultValue={width}
      />
      ×
      <input
        type="number"
        min="100"
        max="4096"
        required
        aria-label={t("height")}
        name="height"
        defaultValue={height}
      />
      <button type="submit">{t("apply")}</button>
      <button type="button" onClick={() => act({ action: "resize", width: height, height: width })}>
        {t("rotate")}
      </button>
    </form>
  )
}

// The screencast is an image. A real, local input also works with mobile keyboards and IMEs.
export function Keyboard({ act }: { act: Action }) {
  const { t } = useMessages(messages)
  const [text, setText] = useState("")
  return (
    <form
      className={styles.row}
      onSubmit={(event) => {
        event.preventDefault()
        if (text)
          act({ action: "type", text }, () =>
            setText((current) => (current === text ? "" : current)),
          )
      }}
    >
      <input
        aria-label={t("input")}
        placeholder={t("inputHint")}
        value={text}
        onChange={(event) => setText(event.target.value)}
        autoComplete="off"
        maxLength={65536}
      />
      <button type="submit" disabled={!text}>
        {t("insert")}
      </button>
      <button type="button" onClick={() => act({ action: "key", key: "Enter" })}>
        Enter ↵
      </button>
    </form>
  )
}
