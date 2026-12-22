import { IconButton, Tooltip } from "@earendil-works/elanor-react"
import { checkValue, defineFacet, Translations, withAbortSignal } from "@earendil-works/pi-roam/v1"
import {
  CloseIcon,
  type Command,
  command,
  type Held,
  StopCircleIcon,
  useAction,
  useCommand,
  useCommandKeys,
  useHeld,
  useMe,
  useMessages,
  WarningIcon,
} from "@earendil-works/pi-roam/v1/web"
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript"
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { voicePlugin } from "../plugin.ts"
import { messages } from "./messages.ts"
import { Transcript, Voice } from "./own.ts"
import { RecordingError, record } from "./record.ts"
import styles from "./voice.module.css"

function MicIcon() {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
    >
      <rect x="7.5" y="2" width="5" height="10" rx="2.5" />
      <path d="M4.5 9.5a5.5 5.5 0 0 0 11 0M10 15v3" />
    </svg>
  )
}

const dictate: Command = {
  id: voicePlugin.id("dictate"),
  title: messages.message("command"),
  icon: MicIcon,
  keys: ["f8"],
}

export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations)
  command(self, dictate)
  composerPart(self, {
    slot: "controls",
    part: voicePlugin.id("microphone"),
    component: VoiceButton,
  })
})

function VoiceButton(props: ComposerButtonProps) {
  const me = useMe()
  if (me?.kind !== "person" || !me.owner) return null
  const { workspace, session, conversation } = props.where
  return <Connection key={`${workspace}/${session}/${conversation}`} {...props} />
}

const NO_READ = [] as const

function Connection(props: ComposerButtonProps) {
  const { workspace, session } = props.where
  const hold = useHeld(Voice, { workspace, agents: session ? "own" : "new" }, NO_READ)
  if (hold.kind !== "ready") return null
  return <Dictation held={hold.held} {...props} />
}

type Take = { controller: AbortController; stop?: () => void }
type Stage = "start" | "preparing" | "recording" | "processing"

function Dictation({
  insert,
  focus,
  held,
}: ComposerButtonProps & { held: Held<typeof Voice, typeof NO_READ> }) {
  const { t } = useMessages(messages)
  const keys = useCommandKeys(dictate)
  const { overlap } = useAction(held)
  const [stage, setStage] = useState<Stage>("start")
  const [error, setError] = useState<string>()
  const active = useRef<Take>(undefined)
  const controls = useRef<HTMLSpanElement>(null)

  const cancel = useCallback(() => {
    active.current?.controller.abort()
    active.current = undefined
    setStage("start")
    setError(undefined)
  }, [])

  useLayoutEffect(() => () => active.current?.controller.abort(), [])

  async function run(take: Take) {
    const { signal } = take.controller
    const { prepare, uploadUrl } = held.plain
    try {
      const checked = await overlap((ctx) => prepare(withAbortSignal(signal, ctx)))
      if (signal.aborted) return
      if (checked.kind === "failed") return setError(checked.error)
      const pcm = await record(signal, (stop) => {
        take.stop = () => {
          take.stop = undefined
          setStage("processing")
          stop()
        }
        setStage("recording")
      })
      if (signal.aborted) return
      const result = await overlap(async (ctx) => {
        const work = AbortSignal.any([signal, AbortSignal.timeout(45_000)])
        const url = await uploadUrl(checked.value, withAbortSignal(work, ctx))
        const response = await fetch(url, {
          method: "PUT",
          body: pcm,
          signal: work,
          redirect: "error",
          mode: "same-origin",
        })
        if (!response.ok) return { error: "failed" } as const
        const value: unknown = await response.json()
        if (checkValue(Transcript, value)) return { error: "failed" } as const
        return value as Transcript
      })
      if (signal.aborted) return
      if (result.kind === "failed") return setError(t("failed"))
      if ("error" in result.value) return setError(t(result.value.error))
      insert(result.value.text)
      focus()
    } catch (failure) {
      if (!signal.aborted)
        setError(t(failure instanceof RecordingError ? failure.reason : "microphone"))
    } finally {
      if (!signal.aborted) {
        active.current = undefined
        setStage("start")
      }
    }
  }

  function toggle() {
    if (active.current) return active.current.stop?.()
    const take = { controller: new AbortController() }
    active.current = take
    setError(undefined)
    setStage("preparing")
    void run(take)
  }
  useCommand(dictate, toggle)

  // Only intercept keys for this composer, before Enter sends or Esc stops the agent.
  useEffect(() => {
    if (stage === "start") return
    const composer = controls.current?.closest("[data-composer]")
    const key = (event: KeyboardEvent) => {
      if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey)
        return
      if (event.key !== "Escape" && event.key !== "Enter") return
      const target = event.target
      if (!(target instanceof Element) || (target !== document.body && !composer?.contains(target)))
        return
      if (event.key === "Enter" && target.closest("button")) return
      event.preventDefault()
      event.stopPropagation()
      if (event.key === "Escape") cancel()
      else if (!event.repeat) active.current?.stop?.()
    }
    window.addEventListener("keydown", key, true)
    window.addEventListener("pagehide", cancel)
    return () => {
      window.removeEventListener("keydown", key, true)
      window.removeEventListener("pagehide", cancel)
    }
  }, [stage, cancel])

  const recording = stage === "recording"
  const label = recording ? t("stop") : t(stage)
  return (
    <span className={styles.controls} ref={controls}>
      {error && (
        <Tooltip.Root open>
          <Tooltip.Trigger
            render={<IconButton aria-label={t("dismiss")} semantic="negative" onClick={cancel} />}
          >
            <WarningIcon />
          </Tooltip.Trigger>
          <Tooltip.Portal>
            <Tooltip.Positioner side="top">
              <Tooltip.Popup>
                <span role="alert">{error}</span>
              </Tooltip.Popup>
            </Tooltip.Positioner>
          </Tooltip.Portal>
        </Tooltip.Root>
      )}
      {stage !== "start" && (
        <IconButton
          density="default"
          hierarchy="tertiary"
          aria-label={t("cancel")}
          title={t("cancel")}
          onClick={cancel}
        >
          <CloseIcon />
        </IconButton>
      )}
      {recording && <Timer label={t("recording")} />}
      {stage === "preparing" || stage === "processing" ? (
        <span role="status">{label}</span>
      ) : (
        <IconButton
          density="default"
          hierarchy="tertiary"
          semantic={recording ? "negative" : "neutral"}
          aria-label={label}
          title={keys ? `${label} (${keys})` : label}
          onClick={toggle}
        >
          {recording ? <StopCircleIcon /> : <MicIcon />}
        </IconButton>
      )}
    </span>
  )
}

function Timer({ label }: { label: string }) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const start = Date.now()
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000)
    return () => clearInterval(timer)
  }, [])
  return (
    <span role="timer" aria-label={label}>
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </span>
  )
}
