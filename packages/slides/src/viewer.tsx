import { IconButton } from "@earendil-works/elanor-react"
import { withAbortSignal } from "@earendil-works/pi-roam/v1"
import {
  AppsIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  OpenInFullIcon,
  SearchIcon,
  useAction,
  useMessages,
} from "@earendil-works/pi-roam/v1/web"
import type { FileViewerProps } from "@earendil-works/pi-roam/v1/web/files"
import { useEffect, useEffectEvent, useRef, useState } from "react"
import { type DeckFile, readDeck } from "./deck.ts"
import { messages } from "./messages.ts"
import { FRAME } from "./own.ts"
import styles from "./viewer.module.css"

type Props = { file: DeckFile; onStatus: FileViewerProps["onStatus"] }

export function Viewer({ file, onStatus }: Props) {
  const { t } = useMessages(messages)
  const ask = useEffectEvent(useAction().overlap)
  const report = useEffectEvent(onStatus)
  const fail = useEffectEvent((key: "invalid" | "large" | "unavailable") =>
    onStatus({ kind: "failed", text: t(key) }),
  )
  const [html, setHtml] = useState<string>()

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      if (signal.aborted) return
      report({ kind: "loading" })
      const result = await ask((ctx) => readDeck(file, withAbortSignal(signal, ctx), signal))
      if (signal.aborted) return
      if (result.kind === "failed") return report({ kind: "failed", text: result.error })
      if ("error" in result.value) return fail(result.value.error)
      setHtml(result.value.html)
    }
    setHtml(undefined)
    queueMicrotask(() => void load())
    return () => controller.abort()
  }, [file])

  if (!html) return null
  return <Player name={file.name} html={html} onStatus={onStatus} />
}

type Slide = { page: number; total: number; notes: string }

function Player({
  name,
  html,
  onStatus,
}: {
  name: string
  html: string
  onStatus: Props["onStatus"]
}) {
  const { t } = useMessages(messages)
  const frame = useRef<HTMLIFrameElement>(null)
  const port = useRef<MessagePort>(undefined)
  const [slide, setSlide] = useState<Slide>()
  const shown = useEffectEvent(() => onStatus({ kind: "shown" }))
  const failed = useEffectEvent(() => onStatus({ kind: "failed", text: t("failed") }))

  useEffect(() => {
    const element = frame.current
    if (!element) return
    function disconnect() {
      window.removeEventListener("message", connect)
      port.current?.close()
      port.current = undefined
    }
    const timeout = setTimeout(() => {
      disconnect()
      failed()
    }, 20000)
    function connect(event: MessageEvent) {
      if (
        event.source !== element?.contentWindow ||
        event.origin !== "null" ||
        event.data !== FRAME
      )
        return
      const channel = event.ports[0]
      if (!channel) return
      window.removeEventListener("message", connect)
      port.current = channel
      channel.onmessage = ({ data }) => {
        if (data === "shown") {
          clearTimeout(timeout)
          shown()
        } else if (
          Number.isSafeInteger(data?.page) &&
          Number.isSafeInteger(data.total) &&
          typeof data.notes === "string"
        ) {
          setSlide({ page: data.page, total: data.total, notes: data.notes.slice(0, 20000) })
        }
      }
      channel.postMessage(html)
    }
    window.addEventListener("message", connect)
    element.src = FRAME
    return () => {
      clearTimeout(timeout)
      disconnect()
    }
  }, [html])

  function send(key: string) {
    frame.current?.focus()
    port.current?.postMessage(key)
  }
  return (
    <div className={styles.viewer}>
      <iframe
        ref={frame}
        className={styles.frame}
        title={name}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        allowFullScreen
      />
      <div className={styles.controls}>
        <span title={name}>{slide ? `${slide.page} / ${slide.total}` : name}</span>
        <IconButton
          aria-label={t("previous")}
          title={t("previous")}
          onClick={() => send("ArrowLeft")}
        >
          <ChevronLeftIcon />
        </IconButton>
        <IconButton aria-label={t("next")} title={t("next")} onClick={() => send("ArrowRight")}>
          <ChevronRightIcon />
        </IconButton>
        <IconButton aria-label={t("search")} title={t("search")} onClick={() => send("g")}>
          <SearchIcon />
        </IconButton>
        <IconButton aria-label={t("overview")} title={t("overview")} onClick={() => send("o")}>
          <AppsIcon />
        </IconButton>
        {document.fullscreenEnabled && (
          <IconButton
            aria-label={t("full")}
            title={t("full")}
            onClick={() => {
              frame.current?.focus()
              void frame.current?.requestFullscreen().catch(() => send("f"))
            }}
          >
            <OpenInFullIcon />
          </IconButton>
        )}
      </div>
      {slide?.notes && (
        <details className={styles.notes} open>
          <summary>{t("notes")}</summary>
          <div key={slide.page}>{slide.notes}</div>
        </details>
      )}
    </div>
  )
}
