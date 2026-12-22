import { Button, Input } from "@earendil-works/elanor-react"
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1"
import {
  type Command,
  command,
  ErrorLine,
  pageHold,
  TitleIcon,
  useAction,
  useCommand,
  useMessages,
} from "@earendil-works/pi-roam/v1/web"
import { MeModalRoute, meRoute } from "@earendil-works/pi-roam/v1/web/chrome"
import { openModalRoute } from "@earendil-works/pi-roam/v1/web/kit"
import { preferenceSection, usePreference } from "@earendil-works/pi-roam/v1/web/preferences"
import { useId, useLayoutEffect, useState } from "react"
import { fontsPlugin } from "../plugin.ts"
import { fallback, fontStack, type Role, roles } from "./families.ts"
import styles from "./fonts.module.css"
import { FontPicker, LoadFonts } from "./installed.tsx"
import { messages } from "./messages.ts"
import { Fonts, MAX_LENGTH } from "./preferences.ts"

const section = "fonts"
const customize: Command = {
  id: fontsPlugin.id("customize"),
  title: messages.message("command"),
  searchTerms: [messages.message("search")],
  icon: TitleIcon,
}

export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations)
  preferenceSection(self, {
    name: section,
    title: messages.message("title"),
    icon: TitleIcon,
    component: FontSettings,
  })
  command(self, customize)
  pageHold(self, FontHold)
})

function FontHold() {
  const [fonts] = usePreference(Fonts)
  useCommand(customize, () =>
    openModalRoute(MeModalRoute, meRoute.format({ kind: "section", name: section })),
  )
  useFont("ui", fonts.ui)
  useFont("prose", fonts.prose)
  useFont("code", fonts.code)
  return null
}

function useFont(role: Role, value: string) {
  useLayoutEffect(() => {
    const stack = fontStack(role, value)
    if (!stack) return
    const root = document.documentElement
    const token = `--semantic-font-family-${role}`
    const previous = root.style.getPropertyValue(token)
    const priority = root.style.getPropertyPriority(token)
    root.style.setProperty(token, stack)
    if (role === "prose") root.classList.add(styles.prose)
    if (role === "code") remeasureTerminals()
    return () => {
      root.style.setProperty(token, previous, priority)
      if (role === "prose") root.classList.remove(styles.prose)
      if (role === "code") remeasureTerminals()
    }
  }, [role, value])
}

// Roam remeasures its terminal cells on content-box resize, not on font changes.
function remeasureTerminals() {
  const screens = document.querySelectorAll("[data-terminal-screen]")
  if (!screens.length) return
  for (const screen of screens) screen.classList.add(styles.measure)
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      for (const screen of screens) screen.classList.remove(styles.measure)
    })
  })
}

function FontSettings() {
  const [current, set] = usePreference(Fonts)
  const [families, setFamilies] = useState<string[]>([])
  const [draft, setDraft] = useState<Partial<typeof current>>({})
  const [saved, setSaved] = useState(false)
  const action = useAction()
  const { t } = useMessages(messages)
  const prefix = useId()
  const values = { ...current, ...draft }
  const dirty = roles.some((role) => values[role] !== current[role])
  const edit = (next: Partial<typeof current>) => {
    setDraft(next)
    setSaved(false)
  }
  const save = async () => {
    if (!dirty || action.pending) return
    const result = await action.run((ctx) => set(values, ctx))
    if (result.kind === "done") {
      setDraft({})
      setSaved(true)
    }
  }
  return (
    <form
      className={styles.settings}
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <div className={styles.field}>
        {families.length ? (
          <span role="status">{t("loaded", families.length)}</span>
        ) : (
          <LoadFonts onLoad={setFamilies} />
        )}
        <div className={styles.hint}>{t("instructions")}</div>
      </div>
      {roles.map((role) => (
        <div key={role} className={styles.field}>
          <label htmlFor={`${prefix}-${role}`}>{t(role)}</label>
          <div className={styles.controls}>
            <Input
              id={`${prefix}-${role}`}
              autoComplete="off"
              spellCheck={false}
              placeholder={t("placeholder")}
              maxLength={MAX_LENGTH}
              readOnly={action.pending}
              value={values[role]}
              onValueChange={(value) => edit({ ...draft, [role]: value })}
            />
            {families.length > 0 && (
              <FontPicker
                families={families}
                label={t(role)}
                value={values[role]}
                disabled={action.pending}
                onChange={(value) => edit({ ...draft, [role]: value })}
              />
            )}
          </div>
          <div
            className={styles.sample}
            style={{ fontFamily: fontStack(role, values[role]) ?? fallback[role] }}
          >
            {t(`${role}Sample`)}
          </div>
          {role === "code" && <div className={styles.hint}>{t("monoHint")}</div>}
        </div>
      ))}
      <ErrorLine text={action.error} />
      <div className={styles.actions}>
        <Button
          hierarchy="secondary"
          type="button"
          disabled={action.pending || !roles.some((role) => values[role])}
          onClick={() => edit(Fonts.default)}
        >
          {t("reset")}
        </Button>
        <span role="status">{saved && t("saved")}</span>
        <Button type="submit" pending={action.pending} disabled={!dirty}>
          {t("save")}
        </Button>
      </div>
    </form>
  )
}
