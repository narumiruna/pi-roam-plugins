import { useMessages } from "@earendil-works/pi-roam/v1/web"
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import { messages } from "./messages.ts"
import styles from "./pane.module.css"
import type { Command, ElementTarget, Point, Region, Viewport } from "./protocol.ts"
import { pagePoint, useTouch } from "./touch.ts"

type ScreenProps = {
  frame: Uint8Array<ArrayBuffer>
  viewport: Viewport
  pendingSize?: React.RefObject<Viewport | undefined>
  mode: "annotate" | "inspect" | "locked" | undefined
  preview: (point: Point) => Promise<ElementTarget | undefined>
  /** Whether the mouse hovers on the page: not while Pi acts there, whose own hovering it would undo. */
  hover: boolean
  action: (command: Command) => void
  children: ReactNode
}

function rectangle(a: Point, b: Point): Region {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  }
}

export function bounds(region: Region, viewport: Viewport) {
  return {
    left: `${(100 * region.x) / viewport.width}%`,
    top: `${(100 * region.y) / viewport.height}%`,
    width: `${(100 * region.width) / viewport.width}%`,
    height: `${(100 * region.height) / viewport.height}%`,
  }
}

function ElementPreview({
  point,
  frame,
  preview,
  viewport,
}: Pick<ScreenProps, "frame" | "preview" | "viewport"> & { point: Point }) {
  const [target, setTarget] = useState<ElementTarget>()
  const latest = useEffectEvent(() => ({ point, frame, preview }))
  // Only one lookup in flight. A new picture can move the target under a stationary pointer.
  useEffect(() => {
    let closed = false
    let last: ReturnType<typeof latest> | undefined
    async function tick() {
      const next = latest()
      if (next.point !== last?.point || next.frame !== last.frame) {
        last = next
        const result = await next.preview(next.point).catch(() => undefined)
        if (closed) return
        setTarget(result)
      }
      timer = setTimeout(tick, 1000 / 30)
    }
    let timer = setTimeout(tick, 0)
    return () => {
      closed = true
      clearTimeout(timer)
    }
  }, [])
  if (!target) return null
  const { region, label } = target
  const box = bounds(region, viewport)
  const left = `clamp(4px, ${box.left}, 100% - 160px)`
  return (
    <>
      <div className={styles.highlight} style={box} />
      <div
        className={styles.elementLabel}
        style={{
          left,
          maxWidth: `min(360px, 100% - ${left} - 4px)`,
          bottom: `clamp(4px, 100% - ${box.top} + 4px, 100% - 28px)`,
        }}
      >
        <bdi>{label}</bdi> {Math.round(region.width)} × {Math.round(region.height)}
      </div>
    </>
  )
}

function keyCommand(event: KeyboardEvent): Command | undefined {
  const { key, metaKey, ctrlKey, altKey, shiftKey } = event
  if (
    event.nativeEvent.isComposing ||
    ["Shift", "Control", "Alt", "Meta", "Dead", "Process"].includes(key)
  )
    return
  if ((metaKey || ctrlKey) && key.toLowerCase() === "v") return // paste delivers the text
  if (!ctrlKey && !metaKey && !altKey && [...key].length === 1) return { action: "type", text: key }
  const chord = [ctrlKey && "Control", metaKey && "Meta", altKey && "Alt", shiftKey && "Shift", key]
  return { action: "key", key: chord.filter(Boolean).join("+") }
}

export function Screen({
  frame,
  viewport,
  pendingSize,
  mode,
  preview,
  hover,
  action,
  children,
}: ScreenProps) {
  const { t } = useMessages(messages)
  const stage = useRef<HTMLDivElement>(null)
  const surface = useRef<HTMLDivElement>(null)
  const image = useRef<HTMLImageElement>(null)
  useLayoutEffect(() => {
    if (!image.current) return
    const url = URL.createObjectURL(
      new Blob([frame], { type: frame[0] === 0xff ? "image/jpeg" : "image/webp" }),
    )
    image.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [frame])
  const [height, setHeight] = useState<number>()
  // Container query lengths can resolve to zero while Pi creates the split.
  useLayoutEffect(() => {
    if (!stage.current) return
    const observer = new ResizeObserver(([{ contentRect }]) => {
      const { width, height } = contentRect
      setHeight(height)
      if (!pendingSize || !width || !height) return
      const clamp = (n: number) => Math.min(4096, Math.max(100, Math.round(n)))
      pendingSize.current = { width: clamp(width), height: clamp(height) }
    })
    observer.observe(stage.current)
    return () => {
      observer.disconnect()
      if (pendingSize) pendingSize.current = undefined
    }
  }, [pendingSize])
  const start = useRef<Point | null>(null)
  const [selection, setSelection] = useState<Region>()
  const [point, setPoint] = useState<Point>()
  useLayoutEffect(() => {
    start.current = null
    setPoint(undefined)
    setSelection(undefined)
  }, [mode])
  function press(
    phase: "down" | "move" | "up" | "cancel",
    client: Point,
    button: "left" | "middle" | "right" = "left",
  ) {
    if (!surface.current || mode === "locked") return
    const at = pagePoint(client, surface.current, viewport)
    if (phase !== "down" && !start.current) {
      if (phase !== "move") return
      if (mode === "annotate") setPoint(at)
      if (mode || !hover) return
    }
    if (phase === "down") {
      setPoint(undefined)
      surface.current.focus({ preventScroll: true })
      start.current = client
    }
    if (!mode) {
      action({ action: "mouse", event: phase === "cancel" ? "up" : phase, ...at, button })
    } else if (phase === "cancel") {
      setSelection(undefined)
    } else if (mode === "inspect") {
      if (phase === "up") action({ action: "inspect", ...at })
    } else if (start.current) {
      // Judge unintentional movement in the pane, not in a possibly much larger viewport.
      const delta = rectangle(start.current, client)
      const region =
        delta.width > 3 && delta.height > 3
          ? rectangle(pagePoint(start.current, surface.current, viewport), at)
          : undefined
      if (phase === "up") {
        action({ action: "annotate", ...(region ?? at) })
        setSelection(undefined)
      } else setSelection(region)
    }
    if (phase === "up" || phase === "cancel") start.current = null
  }
  const { view, handlers } = useTouch({
    stage,
    surface,
    viewport,
    picking: mode !== undefined,
    press,
    action,
  })
  function pointer(event: PointerEvent<HTMLDivElement>, phase: "down" | "move" | "up" | "cancel") {
    if (event.pointerType === "touch") return // the stage's handlers take fingers
    if (phase === "down") {
      if (mode && event.button !== 0) return
      event.currentTarget.setPointerCapture?.(event.pointerId)
    }
    const button = event.button === 2 ? "right" : event.button === 1 ? "middle" : "left"
    press(phase, { x: event.clientX, y: event.clientY }, button)
  }
  return (
    <div ref={stage} className={styles.stage} {...handlers}>
      <div
        className={styles.screen}
        style={{
          width: viewport.width * Math.min(1, (height || viewport.height) / viewport.height),
          maxWidth: "100%",
          aspectRatio: `${viewport.width}/${viewport.height}`,
          transform:
            view.zoom > 1 ? `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` : undefined,
        }}
      >
        <div
          ref={surface}
          role="application"
          aria-label={t("screen")}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the streamed remote application receives keyboard input here.
          tabIndex={0}
          className={styles.input}
          data-mode={mode}
          onPointerDown={(e) => pointer(e, "down")}
          onPointerMove={(e) => pointer(e, "move")}
          onPointerUp={(e) => pointer(e, "up")}
          onPointerCancel={(e) => pointer(e, "cancel")}
          onPointerLeave={() => setPoint(undefined)}
          onContextMenu={(e) => e.preventDefault()}
          onWheel={(e) => {
            const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? viewport.height : 1
            const at = pagePoint({ x: e.clientX, y: e.clientY }, e.currentTarget, viewport)
            action({ action: "scroll", ...at, dx: e.deltaX * scale, dy: e.deltaY * scale })
          }}
          onKeyDown={(e) => {
            if (mode) return
            if (e.key === "Escape") e.currentTarget.blur()
            const command = keyCommand(e)
            if (command) {
              e.preventDefault()
              e.stopPropagation()
              action(command)
            }
          }}
          onPaste={(e) => {
            if (!mode) {
              e.preventDefault()
              action({ action: "type", text: e.clipboardData.getData("text/plain") })
            }
          }}
        >
          <img ref={image} alt={t("page")} draggable={false} />
        </div>
        {selection && <div className={styles.region} style={bounds(selection, viewport)} />}
        {children}
        {point && mode === "annotate" && (
          <ElementPreview point={point} frame={frame} viewport={viewport} preview={preview} />
        )}
      </div>
    </div>
  )
}
