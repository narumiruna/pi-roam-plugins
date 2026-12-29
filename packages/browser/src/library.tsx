import { arr, bool, checkValue, int, obj, type Static, str } from "@earendil-works/pi-roam/v1"
import {
  CloseIcon,
  plugin,
  slotOf,
  useHost,
  useMe,
  useMessages,
  usePageSlot,
} from "@earendil-works/pi-roam/v1/web"
import { memo, useEffect, useRef, useState } from "react"
import { browserPlugin } from "../plugin.ts"
import { messages } from "./messages.ts"
import styles from "./pane.module.css"
import { browserUrl } from "./protocol.ts"

export type LibraryView = "history" | "favorites"

const limit = 200
const maxUrl = 4096
const maxTitle = 256
const entries = arr(
  obj({
    url: str({ max: maxUrl }),
    title: str({ max: maxTitle }),
    time: int({ min: 0, max: 8640000000000000 }),
  }),
  { max: limit },
)
type Entry = Static<typeof entries>[number]
const web = plugin(browserPlugin.name)
function list(name: LibraryView) {
  return web.pageSlot<Entry[]>(name, {
    initial: [],
    stored: {
      version: 1,
      parse(value) {
        if (checkValue(entries, value) !== undefined) return
        return (value as Entry[]).filter(({ url }) => browserUrl(url)?.href === url)
      },
    },
  })
}
const history = list("history")
const favorites = list("favorites")
const recordHistory = web.pageSlot<boolean>("record-history", {
  initial: true,
  stored: { version: 1, schema: bool() },
})

// Record what this person sees, not every frame of the shared Chromium session. Navigation
// remounts on a tab switch; a title that arrives later must not restore a deleted visit.
export function useHistory(address: string, title: string, paused: boolean) {
  const ready = useMe()?.kind === "person"
  const [record] = usePageSlot(recordHistory)
  const visits = slotOf(useHost(), history)
  const last = useRef<{ address: string; entry?: Entry }>(undefined)
  useEffect(() => {
    if (!ready) return
    const previous = last.current
    if (!record || paused) {
      last.current = { address }
      return
    }
    const label = title === address ? "" : title.slice(0, maxTitle)
    if (previous?.address === address) {
      const entry = previous.entry
      if (!entry || !label || entry.title === label || !visits.read().includes(entry)) return
      const updated = { ...entry, title: label }
      previous.entry = updated
      visits.set((all) => all.map((item) => (item === entry ? updated : item)))
      return
    }
    last.current = { address }
    const parsed = browserUrl(address)
    if (!parsed) return
    // Queries and fragments can contain sign-in tokens. Only an explicit favorite keeps them.
    const url = parsed.origin + parsed.pathname
    if (url.length > maxUrl) return
    const entry = { url, title: label, time: Date.now() }
    last.current.entry = entry
    visits.set((all) => [entry, ...all.filter((item) => item.url !== url)].slice(0, limit))
  }, [address, title, paused, ready, record, visits])
}

export const FavoriteButton = memo(function FavoriteButton({
  address,
  title,
  onError,
}: {
  address: string
  title: string
  onError: (message: string) => void
}) {
  const { t } = useMessages(messages)
  const ready = useMe()?.kind === "person"
  const saved = slotOf(useHost(), favorites)
  const [all] = usePageSlot(favorites)
  const url = browserUrl(address)?.href
  const selected = all.some((item) => item.url === url)
  const label = selected ? t("unfavorite") : t("favorite")
  function toggle() {
    if (!url) return
    if (!selected && all.length >= limit) return onError(t("favoritesFull", limit))
    const next = selected
      ? all.filter((item) => item.url !== url)
      : [{ url, title: title.slice(0, maxTitle), time: Date.now() }, ...all]
    if (!saved.set(next)) onError(t("notStored"))
  }
  return (
    <button
      type="button"
      className={styles.star}
      aria-pressed={selected}
      aria-label={label}
      title={label}
      disabled={!ready || !url || url.length > maxUrl}
      onClick={toggle}
    >
      {selected ? "★" : "☆"}
    </button>
  )
})

export function Library({ view, open }: { view: LibraryView; open: (url: string) => void }) {
  const { t } = useMessages(messages)
  return (
    <form
      aria-label={t(view)}
      className={styles.library}
      onSubmit={(event) => {
        event.preventDefault()
        const button = event.nativeEvent.submitter
        if (button instanceof window.HTMLButtonElement) open(button.value)
      }}
    >
      <LibraryContents view={view} />
    </form>
  )
}

// Keep search and the list out of the screencast's render loop.
const LibraryContents = memo(function LibraryContents({ view }: { view: LibraryView }) {
  const { t, locale } = useMessages(messages)
  const recent = view === "history"
  const [all, setAll] = usePageSlot(recent ? history : favorites)
  const [record, setRecord] = usePageSlot(recordHistory)
  const [query, setQuery] = useState("")
  const [confirm, setConfirm] = useState(false)
  const search = recent ? t("searchHistory") : t("searchFavorites")
  const term = query.trim().toLowerCase()
  const shown = all.filter(
    ({ url, title }) => title.toLowerCase().includes(term) || url.toLowerCase().includes(term),
  )
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" })
  return (
    <>
      <div className={styles.row}>
        <input
          type="search"
          aria-label={search}
          placeholder={search}
          autoComplete="off"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {recent &&
          all.length > 0 &&
          (confirm ? (
            <>
              <button type="button" onClick={() => setConfirm(false)}>
                {t("cancel")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAll([])
                  setConfirm(false)
                  setQuery("")
                }}
              >
                {t("confirmClear")}
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setConfirm(true)}>
              {t("clearHistory")}
            </button>
          ))}
      </div>
      <div className={styles.results}>
        {!shown.length && (
          <p>{all.length ? t("noResults") : recent ? t("emptyHistory") : t("emptyFavorites")}</p>
        )}
        {shown.map(({ title, url, time }) => (
          <div className={styles.entry} key={url}>
            <button type="submit" value={url} title={t("openSaved", url)}>
              <span>
                <bdi>{title || url}</bdi>
                {recent && <time>{date.format(time)}</time>}
              </span>
              {title && <small>{url}</small>}
            </button>
            <button
              type="button"
              aria-label={t("removeSaved", title || url)}
              onClick={() => setAll((items) => items.filter((item) => item.url !== url))}
            >
              <CloseIcon size={16} />
            </button>
          </div>
        ))}
      </div>
      {recent && (
        <label className={styles.record}>
          <input
            type="checkbox"
            checked={record}
            onChange={(event) => setRecord(event.target.checked)}
          />
          {t("recordHistory")}
        </label>
      )}
    </>
  )
})
