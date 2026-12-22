import { Button, Checkbox, CopyButton, Text } from "@earendil-works/elanor-react"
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
import { useEffect, useEffectEvent, useId, useState } from "react"
import { messages } from "./messages.ts"
import { type Message, type Publication, Share } from "./own.ts"
import { sharePlugin } from "./plugin.ts"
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
  const prefix = useId()
  const [items, setItems] = useState<Message[]>()
  const [excluded, setExcluded] = useState(new Set<number>())
  const [publication, setPublication] = useState<Publication>()
  const { preview, publish } = held.plain
  // Changing language replaces the action callbacks, not the snapshot being reviewed.
  const readSnapshot = useEffectEvent(() => overlap((ctx) => preview(ctx)))
  useEffect(() => {
    let active = true
    void readSnapshot().then((result) => {
      if (active && result.kind === "done") {
        setExcluded(
          new Set(result.value.filter((item) => item.role === "tools").map((item) => item.id)),
        )
        setItems(result.value)
      }
    })
    return () => {
      active = false
    }
  }, [])

  const share = async () => {
    if (!items) return
    const selection = items.filter(({ id }) => !excluded.has(id))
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
        <a href={url} target="_blank" rel="noreferrer">
          {url}
        </a>
        <div className={styles.actions}>
          <CopyButton value={url}>{t("copy")}</CopyButton>
          {gist && (
            <a href={gist} target="_blank" rel="noreferrer">
              {t("gist")}
            </a>
          )}
        </div>
        <div className={styles.actions}>{reload}</div>
      </div>
    )
  }
  return (
    <div className={styles.pane}>
      <Text>{t("review")}</Text>
      {items === undefined && !error && <Text>{t("loading")}</Text>}
      {items?.length === 0 && <Text>{t("empty")}</Text>}
      {items && items.length > 0 && (
        <div className={styles.list}>
          {items.map(({ id, role, text }) => (
            <article key={id} className={styles.message}>
              <label className={styles.label} htmlFor={`${prefix}-${id}`}>
                <Checkbox.Root
                  id={`${prefix}-${id}`}
                  checked={!excluded.has(id)}
                  disabled={upload.pending}
                  onCheckedChange={(checked) => {
                    const next = new Set(excluded)
                    if (checked) next.delete(id)
                    else next.add(id)
                    setExcluded(next)
                  }}
                >
                  <Checkbox.Indicator />
                </Checkbox.Root>
                {t(role)}
              </label>
              {role === "tools" ? (
                <details className={styles.text}>
                  <summary>{t("showTools")}</summary>
                  <div dir="auto">{text}</div>
                </details>
              ) : (
                <div className={styles.text} dir="auto">
                  {text}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
      <ErrorLine text={error ?? upload.error} />
      <div className={styles.actions}>
        {items && items.length > 0 && (
          <Button
            pending={upload.pending}
            disabled={items.length === excluded.size}
            onClick={share}
          >
            {t("publish")} ({items.length - excluded.size}/{items.length})
          </Button>
        )}
        {reload}
      </div>
    </div>
  )
}
