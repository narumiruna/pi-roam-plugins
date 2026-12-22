import { imageLinks, Markdown } from "@earendil-works/elanor-markdown/react"
import {
  Composer,
  type ComposerActions,
  type ComposerValue,
  Message,
  Text,
} from "@earendil-works/elanor-react"
import { defineFacet, Translations, uuidv7, withCancel } from "@earendil-works/pi-roam/v1"
import {
  type Access,
  ChatBubbleIcon,
  type Command,
  command,
  ErrorLine,
  NotAvailable,
  plugin,
  useAction,
  useCommand,
  useHeld,
  useMessages,
} from "@earendil-works/pi-roam/v1/web"
import {
  SessionParts,
  type SideCommandsProps,
  type SidePartProps,
  sidePart,
} from "@earendil-works/pi-roam/v1/web/transcript"
import { memo, useEffect, useRef, useState } from "react"
import { sideChatPlugin } from "../plugin.ts"
import { messages } from "./messages.ts"
import { QUESTION_LIMIT, SideChat, type Turn } from "./own.ts"
import styles from "./side-chat.module.css"

const askCommand: Command = {
  id: sideChatPlugin.id("ask"),
  title: messages.message("command"),
  icon: ChatBubbleIcon,
}

export default defineFacet((_host, self) => {
  command(self, askCommand)
  self.contribute(Translations, messages.translations)
  self.contribute(SessionParts, [
    sidePart({
      token: plugin("narumiruna.side-chat").sidePart<undefined>("pane"),
      title: messages.message("title"),
      icon: ChatBubbleIcon,
      placement: "beside",
      keepMounted: true,
      commands: SideChatCommands,
      component: SideChatPane,
    }),
  ])
})

function SideChatCommands({ open }: SideCommandsProps<undefined>) {
  useCommand(askCommand, () => open())
  return null
}

const READ = ["turns", "current"] as const

function SideChatPane({ session, conversation }: SidePartProps<undefined>) {
  const [pane] = useState(() => uuidv7())
  const hold = useHeld(SideChat, { session, conversation, pane }, READ)
  const { t } = useMessages(messages)
  switch (hold.kind) {
    case "loading":
      return <Text>{t("loading")}</Text>
    case "failed":
      return <ErrorLine text={hold.error} />
    case "unavailable":
      return <NotAvailable />
    case "ready": {
      const send = hold.held.can.send
      return send ? (
        <Thread key={`${session}/${conversation}`} send={send} {...hold.held.data} />
      ) : (
        <NotAvailable />
      )
    }
  }
}

function Thread({
  send,
  turns,
  current,
}: {
  send: Access<typeof SideChat, "send">
  turns: Turn[]
  current: Turn | null
}) {
  const { t } = useMessages(messages)
  const scroll = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const editor = useRef<ComposerActions>(null)
  const stop = useRef<() => void>(undefined)
  const [draft, setDraft] = useState<ComposerValue>([])
  const [error, setError] = useState<string>()
  const { run, pending } = useAction(send)
  const busy = pending || current !== null
  const text = draft.join("").trim()
  const tooLong = text.length > QUESTION_LIMIT
  const placeholder = t(turns.length || current ? "followUp" : "placeholder")

  useEffect(() => {
    editor.current?.focus()
    return () => stop.current?.()
  }, [])

  useEffect(() => {
    const list = scroll.current
    if (list && follow.current) list.scrollTop = list.scrollHeight
  }, [turns, current])

  const submit = async (value: ComposerValue) => {
    const question = value.join("").trim()
    if (busy || !question || question.length > QUESTION_LIMIT) return
    const result = await run(async (ctx) => {
      const { context, cancel } = withCancel(ctx)
      stop.current = cancel
      follow.current = true
      setError(undefined)
      setDraft([])
      await send.ask(question, context)
    })
    if (result.kind === "busy") return
    if (result.kind === "failed") {
      if (stop.current) setError(result.error)
      setDraft((next) => [question + (next.length ? `\n${next.join("")}` : "")])
    }
    stop.current = undefined
  }

  const cancel = () => {
    stop.current?.()
    stop.current = undefined
  }

  return (
    <div className={styles.pane}>
      <div
        className={styles.thread}
        ref={scroll}
        role="log"
        aria-label={t("title")}
        onScroll={({ currentTarget: list }) => {
          follow.current = list.scrollHeight - list.scrollTop - list.clientHeight < 40
        }}
      >
        {turns.length === 0 && !current && <div className={styles.intro}>{t("intro")}</div>}
        {turns.map((turn) => (
          <Exchange key={turn.id} turn={turn} />
        ))}
        {current && <Exchange key={current.id} turn={current} writing />}
      </div>
      <ErrorLine text={tooLong ? t("tooLong") : error} />
      <Composer.Root
        actionsRef={editor}
        value={draft}
        onValueChange={setDraft}
        toText={(value) => value.join("")}
        onSubmit={submit}
        submitShortcut="enter"
      >
        <Composer.Panel>
          <Composer.InputGroup>
            <Composer.Prompt aria-label={placeholder} placeholder={placeholder} />
            <Composer.Controls className={styles.controls}>
              {busy ? (
                <Composer.Stop key="stop" aria-label={t("stop")} onClick={cancel} />
              ) : (
                <Composer.Submit key="send" aria-label={t("send")} disabled={!text || tooLong} />
              )}
            </Composer.Controls>
          </Composer.InputGroup>
          <Composer.Footer className={styles.footer}>
            <span>{t("footer")}</span>
          </Composer.Footer>
        </Composer.Panel>
      </Composer.Root>
    </div>
  )
}

const Exchange = memo(function Exchange({
  turn,
  writing = false,
}: {
  turn: Turn
  writing?: boolean
}) {
  const { t } = useMessages(messages)
  return (
    <>
      <Message.Root align="end" aria-label={t("you")}>
        <Message.Bubble>
          <Message.Text>{turn.question}</Message.Text>
        </Message.Bubble>
      </Message.Root>
      <article className={styles.answer} aria-label={t("title")}>
        {turn.answer ? (
          <Markdown text={turn.answer} components={imageLinks} breaks writing={writing} />
        ) : (
          <Text>{t("waiting")}</Text>
        )}
      </article>
    </>
  )
})
