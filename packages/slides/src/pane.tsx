import { Button, Text } from "@earendil-works/elanor-react"
import type { SessionId } from "@earendil-works/pi-roam/v1"
import { Files } from "@earendil-works/pi-roam/v1/files"
import type { Location } from "@earendil-works/pi-roam/v1/harness"
import {
  ErrorLine,
  FolderOpenIcon,
  NotAvailable,
  type PlainAccess,
  useAction,
  useComponent,
  useHeld,
  useMessages,
} from "@earendil-works/pi-roam/v1/web"
import { FilePicker, type ViewerStatus } from "@earendil-works/pi-roam/v1/web/files"
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions"
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript"
import { useState } from "react"
import type { DeckFile } from "./deck.ts"
import { messages } from "./messages.ts"
import styles from "./viewer.module.css"
import { Viewer } from "./viewer.tsx"

const READ = [] as const

export function SlidesPane({ session, conversation }: SidePartProps<undefined>) {
  const { t } = useMessages(messages)
  const location = useConversationLocation(session, conversation)
  const at = location.kind === "ready" ? location.chosen : null
  const hold = useHeld(Files, at ? { workspace: session, machine: at.machine } : undefined, READ)
  if (location.kind === "failed") return <ErrorLine text={location.error} />
  if (location.kind === "loading") return <Text>{t("loading")}</Text>
  if (!at || hold.kind === "unavailable") return <NotAvailable />
  if (hold.kind === "failed") return <ErrorLine text={hold.error} />
  if (hold.kind === "loading") return <Text>{t("loading")}</Text>
  return (
    <Browser
      key={`${session}/${at.machine}/${at.folder}`}
      session={session}
      at={at}
      files={hold.held.plain}
    />
  )
}

function Browser({
  session,
  at,
  files,
}: {
  session: SessionId
  at: Location
  files: PlainAccess<typeof Files>
}) {
  const { t } = useMessages(messages)
  const Picker = useComponent(FilePicker)
  const [file, setFile] = useState<DeckFile>()
  const [status, report] = useState<ViewerStatus>({ kind: "loading" })
  const { run, pending, error } = useAction(files)
  async function pick(path: string) {
    const result = await run((ctx) => files.info({ path }, ctx))
    if (result.kind !== "done") return
    const entry = result.value
    report({ kind: "loading" })
    setFile({
      name: entry.name,
      size: entry.size,
      url: async (lasts, ctx) => (await files.download({ path: entry.path, lasts }, ctx)).url,
    })
  }
  if (!file) {
    if (!Picker) return <NotAvailable />
    return (
      <div className={styles.pane}>
        <div className={styles.hint}>{t("pick")}</div>
        <code className={styles.hint}>npx slidev export --format html</code>
        <ErrorLine text={error} />
        <Picker
          frame="inline"
          workspace={session}
          machine={at.machine}
          start={at.folder}
          onClose={() => {}}
          onPick={(path) => {
            if (!pending) void pick(path)
          }}
        />
      </div>
    )
  }
  return (
    <div className={styles.pane}>
      <Button
        density="compact"
        hierarchy="tertiary"
        iconStart={<FolderOpenIcon />}
        onClick={() => setFile(undefined)}
      >
        {t("another")}
      </Button>
      {status.kind === "loading" && <Text>{t("loading")}</Text>}
      {status.kind === "failed" ? (
        <ErrorLine text={status.text} />
      ) : (
        <Viewer file={file} onStatus={report} />
      )}
    </div>
  )
}
