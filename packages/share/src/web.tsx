import { Button, CopyButton, Link, Text } from "@earendil-works/elanor-react"
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1"
import {
  type Command,
  command,
  ErrorLine,
  type Held,
  LinkIcon,
  NotAvailable,
  plugin,
  useAction,
  useCommand,
  useHeld,
  useMe,
  useMessages,
} from "@earendil-works/pi-roam/v1/web"
import {
  SessionParts,
  type SideCommandsProps,
  type SidePartProps,
  sidePart,
} from "@earendil-works/pi-roam/v1/web/transcript"
import { useEffect, useEffectEvent, useState } from "react"
import { sharePlugin } from "../plugin.ts"
import { messages } from "./messages.ts"
import { type Message, type Publication, Share } from "./own.ts"
import { Picker } from "./picker.tsx"
import styles from "./share.module.css"

const shareCommand: Command = {
  id: sharePlugin.id("share-conversation"),
  title: messages.message("command"),
  searchTerms: [messages.message("search")],
  icon: LinkIcon,
}

const pane = plugin("narumiruna.share").sidePart<undefined>("preview")

export default defineFacet((_host, self) => {
  command(self, shareCommand)
  self.contribute(Translations, messages.translations)
  self.contribute(SessionParts, [
    sidePart({
      token: pane,
      title: messages.message("title"),
      icon: LinkIcon,
      opens: "open",
      commands: ShareCommands,
      component: SharePane,
      keepMounted: true,
    }),
  ])
})

function ShareCommands({ open }: SideCommandsProps<undefined>) {
  const me = useMe()
  useCommand(shareCommand, me?.kind === "person" && me.owner ? () => open() : undefined)
  return null
}

const NO_READ = [] as const

function SharePane({ session, conversation }: SidePartProps<undefined>) {
  const hold = useHeld(Share, { session, conversation }, NO_READ)
  const [revision, setRevision] = useState(0)
  const { t } = useMessages(messages)
  switch (hold.kind) {
    case "loading":
      return <Text>{t("loading")}</Text>
    case "failed":
      return <ErrorLine text={hold.error} />
    case "unavailable":
      return <NotAvailable />
    case "ready":
      return (
        <Preview
          key={`${session}/${conversation}/${revision}`}
          held={hold.held}
          refresh={() => setRevision(revision + 1)}
        />
      )
  }
}

function Preview({
  held,
  refresh,
}: {
  held: Held<typeof Share, typeof NO_READ>
  refresh: () => void
}) {
  const { t } = useMessages(messages)
  const { overlap, error } = useAction(held)
  const upload = useAction(held)
  const [items, setItems] = useState<Message[]>()
  const [publication, setPublication] = useState<Publication>()
  const { preview, publish } = held.plain
  // Changing language replaces the action callbacks, not the snapshot being reviewed.
  const readSnapshot = useEffectEvent(() => overlap((ctx) => preview(ctx)))
  useEffect(() => {
    let active = true
    void readSnapshot().then((result) => {
      if (active && result.kind === "done") {
        setItems(result.value)
      }
    })
    return () => {
      active = false
    }
  }, [])

  const share = async (selection: Message[]) => {
    const result = await upload.run((ctx) => publish(selection, ctx))
    if (result.kind === "done") setPublication(result.value)
  }

  const reload = (
    <Button hierarchy="secondary" disabled={upload.pending} onClick={refresh}>
      {t("refresh")}
    </Button>
  )
  if (publication) {
    const { url, gist } = publication
    return (
      <div className={styles.pane}>
        <Text>{t(gist ? "doneGist" : "doneRadius")}</Text>
        <Link href={url} target="_blank" rel="noreferrer">
          {url}
        </Link>
        <div className={styles.actions}>
          <CopyButton value={url}>{t("copy")}</CopyButton>
          {gist && (
            <Link href={gist} target="_blank" rel="noreferrer">
              {t("gist")}
            </Link>
          )}
        </div>
        <div className={styles.actions}>{reload}</div>
      </div>
    )
  }
  if (items?.length) {
    return (
      <Picker
        messagesToShare={items}
        refresh={refresh}
        publish={share}
        pending={upload.pending}
        error={upload.error}
      />
    )
  }
  return (
    <div className={styles.pane}>
      <ErrorLine text={error} />
      {!error && <Text>{t(items ? "empty" : "loading")}</Text>}
      <div className={styles.actions}>{reload}</div>
    </div>
  )
}
