import {
  checkValue,
  defineFacet,
  type SessionId,
  Translations,
  uuidv7,
} from "@earendil-works/pi-roam/v1"
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness"
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions"
import {
  CheckRow,
  command,
  ErrorLine,
  PublicIcon,
  plugin,
  useAction,
  useCommand,
  useHeld,
  useMessages,
  useRegistry,
} from "@earendil-works/pi-roam/v1/web"
import { type SwitchLabel, switchesPage } from "@earendil-works/pi-roam/v1/web/harness"
import { ConversationPicker } from "@earendil-works/pi-roam/v1/web/sessions"
import {
  type AttachReport,
  ComposerParts,
  SessionParts,
  type SideCommandsProps,
  type SidePartProps,
  sidePart,
} from "@earendil-works/pi-roam/v1/web/transcript"
import { useMemo, useState } from "react"
import { browserPlugin } from "../plugin.ts"
import { feedback } from "./feedback.ts"
import { messages } from "./messages.ts"
import { BROWSER_SWITCHES, Browser, BrowserToolsKind } from "./own.ts"
import { BrowserPane } from "./pane.tsx"
import type { Annotation, Command, Reply } from "./protocol.ts"

const token = plugin(browserPlugin.name).sidePart<ConversationKey | undefined>("pane")
const labels = Object.fromEntries(
  BROWSER_SWITCHES.map((name) => [
    name,
    { label: messages.message("tool", name[0].toUpperCase() + name.slice(1)) },
  ]),
) as Record<(typeof BROWSER_SWITCHES)[number], SwitchLabel>

const show = { id: browserPlugin.id("show"), title: messages.message("command"), icon: PublicIcon }
function BrowserCommands({ open }: SideCommandsProps<ConversationKey | undefined>) {
  useCommand(show, () => open())
  return null
}

export default defineFacet((_host, self) => {
  command(self, show)
  self.contribute(Translations, messages.translations)
  self.contribute(SessionParts, [
    sidePart({
      token,
      title: messages.message("title"),
      icon: PublicIcon,
      component: BrowserView,
      placement: "beside",
      commands: BrowserCommands,
      keepMounted: true,
      route: {
        parse: (segments) => {
          const [value] = segments
          if (
            segments.length > 1 ||
            (value !== undefined && checkValue(ConversationKey, value) !== undefined)
          )
            return undefined
          return { value: value as ConversationKey | undefined, inner: [] }
        },
        format: (value) => (value === undefined ? [] : [value]),
      },
    }),
  ])
  switchesPage(self, BrowserToolsKind, {
    makeRow: CheckRow,
    icon: PublicIcon,
    switches: BROWSER_SWITCHES,
    labels,
    title: messages.message("tools"),
    note: messages.message("note"),
    hiddenLine: messages.message("hidden"),
  })
})

function BrowserView({ session, conversation, route }: SidePartProps<ConversationKey | undefined>) {
  const active = route.value ?? conversation
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        minHeight: 0,
        flex: 1,
        minWidth: 0,
      }}
    >
      <ConversationPicker session={session} value={active} onPick={route.go} />
      <Connected key={`${session}:${active}`} session={session} conversation={active} />
    </div>
  )
}

const none = [] as const
function Connected({
  session,
  conversation,
}: {
  session: SessionId
  conversation: ConversationKey
}) {
  const { t } = useMessages(messages)
  const hold = useHeld(Browser, { session }, none)
  const browser = hold.kind === "ready" ? hold.held : undefined
  const { overlap } = useAction(browser)
  const feed = useHeld(AgentConversation, { session, conversation }, none)
  const sender = feed.kind === "ready" ? feed.held : undefined
  const submit = useAction(sender)
  const parts = useRegistry(ComposerParts)
  const files = parts?.get("pi.files.attach")?.value
  const Attacher = files?.slot === "attach" ? files.component : undefined
  const [upload, setUpload] = useState<AttachReport>({ kind: "loading" })
  const where = useMemo(
    () => ({ workspace: session, session, conversation }),
    [session, conversation],
  )
  if (!browser) {
    if (hold.kind === "loading") return null
    return (
      <ErrorLine
        text={
          hold.kind === "failed"
            ? hold.error
            : hold.kind === "unavailable"
              ? (hold.why ?? t("unavailable"))
              : undefined
        }
      />
    )
  }
  const remote = browser.plain
  async function run(command: Command, expectedTab?: string): Promise<Reply> {
    const result = await overlap((ctx) => remote.run({ conversation, command, expectedTab }, ctx))
    if (result.kind === "failed") throw new Error(result.error)
    const reply: Reply = JSON.parse(result.value.reply)
    if (reply.state) reply.state.frame = result.value.frame as Uint8Array<ArrayBuffer> | undefined
    return reply
  }
  async function send(annotations: Annotation[], message: string) {
    const channel = sender?.can.send
    if (!channel) throw new Error(t("noSend"))
    if (!Attacher || upload.kind !== "attach")
      throw new Error(upload.kind === "none" ? upload.why : t("noAttach"))
    // Recheck the session before sharing captured content. A share may have changed since capture.
    await run({ action: "state" })
    const parts = await feedback(annotations, message, upload.attach)
    const result = await submit.run((ctx) =>
      channel.submit({ parts, whenBusy: "steer", requestId: uuidv7() }, ctx),
    )
    if (result.kind !== "done")
      throw new Error(result.kind === "failed" ? result.error : t("sending"))
  }
  return (
    <>
      {Attacher && <Attacher where={where} report={setUpload} />}
      <BrowserPane run={run} send={send} />
    </>
  )
}
