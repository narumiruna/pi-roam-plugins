import { Button } from "@earendil-works/elanor-react"
import { withAbortSignal } from "@earendil-works/pi-roam/v1"
import { RestartAltIcon, useAction, useMessages } from "@earendil-works/pi-roam/v1/web"
import type { FileViewerProps } from "@earendil-works/pi-roam/v1/web/files"
import { useEffect, useEffectEvent, useRef, useState } from "react"
import { messages } from "./messages.ts"
import { disposeModel, ExternalResource, type Model, readModel } from "./model.ts"
import styles from "./viewer.module.css"
import { createViewport } from "./viewport.ts"

const MAX_BYTES = 64 * 1024 * 1024

export function ModelViewer({ file, onStatus }: FileViewerProps) {
  const { t } = useMessages(messages)
  const canvas = useRef<HTMLCanvasElement>(null)
  const viewport = useRef<ReturnType<typeof createViewport>>(undefined)
  const [wireframe, setWireframe] = useState(false)
  const ask = useEffectEvent(useAction().overlap)
  const report = useEffectEvent(onStatus)
  const fail = useEffectEvent((key: "unavailable" | "external" | "invalid" | "large" | "webgl") =>
    onStatus({ kind: "failed", text: t(key) }),
  )

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let release: (() => void) | undefined
    async function load() {
      if (file.size > MAX_BYTES) return fail("large")
      report({ kind: "loading" })
      const result = await ask(async (ctx) => {
        const url = await file.url("once", withAbortSignal(signal, ctx))
        const response = await fetch(url, { signal })
        return response.ok ? response.arrayBuffer() : undefined
      })
      if (signal.aborted) return
      if (result.kind === "failed") return report({ kind: "failed", text: result.error })
      if (!result.value) return fail("unavailable")
      if (result.value.byteLength > MAX_BYTES) return fail("large")
      let model: Model
      try {
        model = await readModel(file.name, result.value)
      } catch (error) {
        if (!signal.aborted) fail(error instanceof ExternalResource ? "external" : "invalid")
        return
      }
      if (signal.aborted || !canvas.current) return disposeModel(model.root)
      try {
        viewport.current = createViewport(canvas.current, model)
      } catch {
        disposeModel(model.root)
        return fail("webgl")
      }
      release = () => disposeModel(model.root)
      setWireframe(false)
      report({ kind: "shown" })
    }
    // A discarded mount (including StrictMode's first pass) must not request a signed URL.
    queueMicrotask(() => {
      if (!signal.aborted) void load()
    })
    return () => {
      controller.abort()
      viewport.current?.dispose()
      viewport.current = undefined
      release?.()
    }
  }, [file])

  return (
    <div className={styles.viewer}>
      <canvas className={styles.canvas} ref={canvas} aria-label={`${t("title")}: ${file.name}`} />
      <div className={styles.controls}>
        <span>{t("controls")}</span>
        <Button
          density="compact"
          hierarchy={wireframe ? "secondary" : "tertiary"}
          aria-pressed={wireframe}
          onClick={() => {
            viewport.current?.wireframe(!wireframe)
            setWireframe(!wireframe)
          }}
        >
          {t("wireframe")}
        </Button>
        <Button
          density="compact"
          hierarchy="tertiary"
          iconStart={<RestartAltIcon />}
          onClick={() => viewport.current?.reset()}
        >
          {t("reset")}
        </Button>
      </div>
    </div>
  )
}
