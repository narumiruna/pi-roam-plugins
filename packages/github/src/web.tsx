import {
  type Context,
  defineFacet,
  Translations,
  withAbortSignal,
} from "@earendil-works/pi-roam/v1"
import {
  CodeIcon,
  command,
  ErrorLine,
  NotAvailable,
  plugin,
  useAction,
  useCommand,
  useHeld,
  useMe,
  useMessages,
} from "@earendil-works/pi-roam/v1/web"
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions"
import {
  composerPart,
  SessionParts,
  type SideCommandsProps,
  type SidePartProps,
  sidePart,
} from "@earendil-works/pi-roam/v1/web/transcript"
import { githubPlugin } from "../plugin.ts"
import { messages } from "./messages.ts"
import { GitHub, type Result } from "./own.ts"
import { Pane } from "./pane.tsx"
import { draftTargets } from "./reference.tsx"

const show = { id: githubPlugin.id("show"), title: messages.message("command"), icon: CodeIcon }
function useOwner() {
  const me = useMe()
  return me?.kind === "person" && me.owner
}
function Commands({ open }: SideCommandsProps<undefined>) {
  useCommand(show, useOwner() ? () => open() : undefined)
  return null
}

export default defineFacet((_host, self) => {
  const drafts = draftTargets()
  command(self, show)
  self.contribute(Translations, messages.translations)
  composerPart(self, { slot: "below", part: githubPlugin.id("draft"), component: drafts.Target })
  self.contribute(SessionParts, [
    sidePart({
      token: plugin(githubPlugin.name).sidePart<undefined>("pane"),
      title: messages.message("title"),
      icon: CodeIcon,
      placement: "beside",
      keepMounted: true,
      commands: Commands,
      component: function GitHubPane(props) {
        const { t } = useMessages(messages)
        return useOwner() ? (
          <Connected {...props} insert={(text) => drafts.insert(props, text)} />
        ) : (
          <p>{t("owner")}</p>
        )
      },
    }),
  ])
})

function Connected({
  session,
  conversation,
  insert,
}: SidePartProps<undefined> & { insert: (text: string) => boolean }) {
  const location = useConversationLocation(session, conversation)
  const held = useHeld(GitHub, { session, conversation }, [] as const)
  const { t } = useMessages(messages)
  const { overlap } = useAction(held.kind === "ready" ? held.held : undefined)
  if (location.kind === "failed") return <ErrorLine text={location.error} />
  if (held.kind === "failed") return <ErrorLine text={held.error} />
  if (location.kind === "unavailable" || held.kind === "unavailable") return <NotAvailable />
  if (location.kind !== "ready" || held.kind !== "ready") return <p>{t("loading")}</p>
  const api = held.held.plain
  const call = async <T,>(
    signal: AbortSignal,
    fn: (ctx: Context) => Promise<Result<T>>,
  ): Promise<Result<T>> => {
    const answer = await overlap((ctx) => fn(withAbortSignal(signal, ctx)))
    return answer.kind === "done" ? answer.value : { error: "failed" }
  }
  const key = JSON.stringify([session, conversation, location.chosen])
  return (
    <Pane
      key={key}
      insert={insert}
      client={{
        repositories: (signal) => call(signal, (ctx) => api.repositories(ctx)),
        list: (args, signal) => call(signal, (ctx) => api.list(args, ctx)),
        detail: (args, signal) => call(signal, (ctx) => api.detail(args, ctx)),
        log: (args, signal) => call(signal, (ctx) => api.log(args, ctx)),
      }}
    />
  )
}
