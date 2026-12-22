import { Button, SearchableDropdown as Dropdown } from "@earendil-works/elanor-react"
import { useMessages } from "@earendil-works/pi-roam/v1/web"
import { useState } from "react"
import styles from "./fonts.module.css"
import { messages } from "./messages.ts"
import { MAX_LENGTH } from "./preferences.ts"

type FontWindow = Window & {
  queryLocalFonts?: () => Promise<readonly { family: string }[]>
}

export function LoadFonts({ onLoad }: { onLoad: (families: string[]) => void }) {
  const { t } = useMessages(messages)
  const [status, setStatus] = useState<"idle" | "loading" | "unavailable" | "empty">("idle")
  const browser = window as FontWindow
  if (!browser.queryLocalFonts) {
    return <div className={styles.hint}>{t("unsupported")}</div>
  }

  // Font access requires a user gesture. Never query on mount or send the inventory to Roam.
  const load = async () => {
    if (!browser.queryLocalFonts || status === "loading") return
    setStatus("loading")
    try {
      const faces = await browser.queryLocalFonts()
      const names = new Set(faces.map(({ family }) => family.trim()).filter(Boolean))
      if (!names.size) {
        setStatus("empty")
        return
      }
      onLoad([...names].sort(new Intl.Collator(undefined, { numeric: true }).compare))
    } catch {
      setStatus("unavailable")
    }
  }
  return (
    <div className={styles.load}>
      <Button type="button" hierarchy="secondary" pending={status === "loading"} onClick={load}>
        {status === "loading" ? t("loading") : t("load")}
      </Button>
      <span className={styles.hint} role="status">
        {status === "unavailable" || status === "empty" ? t(status) : t("private")}
      </span>
    </div>
  )
}

export function FontPicker({
  families,
  label,
  value,
  onChange,
  disabled,
}: {
  families: readonly string[]
  label: string
  value: string
  onChange: (value: string) => void
  disabled: boolean
}) {
  const { t } = useMessages(messages)
  const [primary] = value.split(",", 1)
  const suffix = value.slice(primary.length)
  const first = primary.trim()
  return (
    <Dropdown.Root
      items={families}
      disabled={disabled}
      value={families.includes(first) ? first : null}
      onValueChange={(name) => {
        if (name !== null) onChange(name + suffix)
      }}
    >
      <Dropdown.Trigger aria-label={t("browseFor", label)}>
        {t("browse")}
        <Dropdown.Icon />
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Positioner align="end">
          <Dropdown.Popup aria-label={t("browseFor", label)}>
            <Dropdown.InputGroup>
              <Dropdown.Input aria-label={t("find")} placeholder={t("find")} />
            </Dropdown.InputGroup>
            <Dropdown.Empty>{t("noMatches")}</Dropdown.Empty>
            <Dropdown.List aria-label={t("browseFor", label)}>
              {(name: string) => (
                <Dropdown.Item
                  key={name}
                  value={name}
                  disabled={name.length + suffix.length > MAX_LENGTH}
                >
                  {name}
                  <Dropdown.ItemIndicator />
                </Dropdown.Item>
              )}
            </Dropdown.List>
          </Dropdown.Popup>
        </Dropdown.Positioner>
      </Dropdown.Portal>
    </Dropdown.Root>
  )
}
