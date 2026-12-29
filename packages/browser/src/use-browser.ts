import { useEffect, useEffectEvent, useRef, useState } from "react"
import type { BrowserState, Command, Reply, Viewport } from "./protocol.ts"

export type Run = (command: Command, expectedTab?: string) => Promise<Reply>

export function useBrowser(run: Run) {
  const pane = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<BrowserState>()
  const [installation, setInstallation] = useState<string>()
  const [canInstall, setCanInstall] = useState(false)
  const [error, setError] = useState("")
  const [connectionError, setConnectionError] = useState("")
  const pendingSize = useRef<Viewport | undefined>(undefined)
  const poll = useEffectEvent((since?: number) => {
    const size = pendingSize.current
    pendingSize.current = undefined
    return run({ action: "state", since, pane: size })
  })
  useEffect(() => {
    let closed = false
    let timer: ReturnType<typeof setTimeout>
    let previous: BrowserState | undefined
    const visible = () => !document.hidden && pane.current?.checkVisibility?.() !== false
    async function tick() {
      const start = performance.now()
      let interval = 250
      try {
        if (!visible()) return
        const reply = await poll(previous?.revision)
        // A navigation that arrives after hiding the pane must not enter history.
        if (closed || !visible()) return
        setConnectionError("")
        setInstallation(reply.installation)
        setCanInstall(!!reply.canInstall)
        let next = reply.state
        if (next?.active) {
          interval = 1000 / 30
          if (next.active === previous?.active && !next.frame) {
            next = { ...next, frame: previous.frame, revision: previous.revision }
          }
        } else if (reply.installation) interval = 1000
        setState(next)
        previous = next
      } catch (reason) {
        if (closed) return
        interval = 2000
        previous = undefined
        setState(undefined)
        setConnectionError(String(reason))
      } finally {
        if (!closed) timer = setTimeout(tick, Math.max(0, interval - (performance.now() - start)))
      }
    }
    void tick()
    return () => {
      closed = true
      clearTimeout(timer)
    }
  }, [])

  // Preserve pointer and key ordering. Coalesce moves and wheel deltas only within one tab.
  const queue = useRef(Promise.resolve())
  const waiting = useRef<{ command: Command; tab?: string }>(undefined)
  function act(command: Command, done?: (reply: Reply) => void) {
    const tab = state?.active
    const moving = command.action === "mouse" && command.event === "move"
    const last = waiting.current
    if (last && last.tab === tab) {
      if (moving && last.command.action === "mouse") {
        last.command = command
        return
      }
      const wheel = last.command
      if (
        command.action === "scroll" &&
        wheel.action === "scroll" &&
        wheel.x === command.x &&
        wheel.y === command.y
      ) {
        last.command = { ...command, dx: wheel.dx + command.dx, dy: wheel.dy + command.dy }
        return
      }
    }
    const entry = { command, tab }
    waiting.current = moving || command.action === "scroll" ? entry : undefined
    async function send() {
      if (waiting.current === entry) waiting.current = undefined
      try {
        const reply = await run(entry.command, tab)
        done?.(reply)
      } catch (reason) {
        setError(String(reason))
      }
    }
    // Never put a pause behind a slow navigation.
    if (command.action === "pause" || command.action === "resume") void send()
    else queue.current = queue.current.then(send)
  }
  return {
    pane,
    pendingSize,
    state,
    installation,
    canInstall,
    act,
    error,
    setError,
    connectionError,
  }
}
