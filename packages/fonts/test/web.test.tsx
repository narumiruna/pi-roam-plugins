import assert from "node:assert/strict"
import { test } from "node:test"
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1"
import { pageStandIns } from "@earendil-works/pi-roam/v1/testing/page"
import { useRegistry } from "@earendil-works/pi-roam/v1/web"
import { PreferenceSections } from "@earendil-works/pi-roam/v1/web/preferences"
import { waitFor } from "@testing-library/dom"
import { Fonts } from "../src/preferences.ts"
import fontsWeb from "../web.tsx"

function Settings() {
  const fonts = useRegistry(PreferenceSections)?.find((item) => item.name === "fonts")
  return fonts && <fonts.component piece={[]} onPiece={() => {}} />
}

const options = {
  builtIns: ["commands", "things", "preferences"],
  facets: [{ name: "narumiruna.fonts", facet: fontsWeb }],
}

test("the command opens the personal Fonts section", async (t) => {
  const page = await pageStandIns(options, context)
  t.after(() => page.close(context))
  page.render(null)
  await page.user.keyboard("{Control>}k{/Control}")
  await page.user.click(await page.screen.findByText("Customize fonts"))
  assert.equal(
    new URL(page.history.url, "http://localhost").searchParams.get("modal"),
    "pi.chrome.me/fonts",
  )
})

test("preview is local until Save, then Restore defaults removes the overrides", async (t) => {
  const page = await pageStandIns(options, context)
  t.after(() => page.close(context))
  const { screen, user } = page
  page.render(<Settings />)
  const root = document.documentElement
  root.style.setProperty("--semantic-font-family-ui", "Existing", "important")
  await screen.findByText(/can’t list local fonts/)
  assert.equal(screen.queryByText("Load installed fonts"), null)
  await user.type(screen.getByLabelText("Interface"), "Inter")
  await user.type(screen.getByLabelText("Chat and prose"), "Georgia")
  await user.type(screen.getByLabelText("Code and terminals"), "Fira Code")
  assert.match(screen.getByText(/~\/roam/).style.fontFamily, /Fira Code/)
  assert.equal(root.style.getPropertyValue("--semantic-font-family-code"), "")
  assert.equal(page.log.calls.length, 0)
  const save = screen.getByRole("button", { name: "Save" })
  await user.click(save)
  await screen.findByText("Saved")
  assert.deepEqual(
    page.log.calls.map((call) => call.args),
    [{ version: 1, value: { ui: "Inter", prose: "Georgia", code: "Fira Code" } }],
  )
  assert.match(root.style.getPropertyValue("--semantic-font-family-ui"), /Inter/)
  assert.match(root.style.getPropertyValue("--semantic-font-family-prose"), /Georgia/)
  assert.match(root.style.getPropertyValue("--semantic-font-family-code"), /Fira Code/)
  await user.click(screen.getByRole("button", { name: "Restore defaults" }))
  await user.click(save)
  await screen.findByText("Saved")
  assert.equal(root.style.getPropertyValue("--semantic-font-family-ui"), "Existing")
  assert.equal(root.style.getPropertyPriority("--semantic-font-family-ui"), "important")
  assert.equal(root.style.getPropertyValue("--semantic-font-family-prose"), "")
  assert.equal(root.style.getPropertyValue("--semantic-font-family-code"), "")
})

test("the page follows stored and remote changes with settings closed and cleans up on unload", async () => {
  const page = await pageStandIns(
    { ...options, preferences: [[Fonts, { ...Fonts.default, code: "FreeMono" }]] },
    context,
  )
  const root = document.documentElement
  try {
    page.render(null)
    await waitFor(() =>
      assert.match(root.style.getPropertyValue("--semantic-font-family-code"), /FreeMono/),
    )
    page.behavior.setPreference(Fonts, { ...Fonts.default, ui: "Verdana" })
    await waitFor(() =>
      assert.match(root.style.getPropertyValue("--semantic-font-family-ui"), /Verdana/),
    )
    assert.equal(root.style.getPropertyValue("--semantic-font-family-code"), "")
  } finally {
    await page.close(context)
  }
  assert.equal(root.style.getPropertyValue("--semantic-font-family-ui"), "")
})

test("local font access is opt-in; search picks one family and keeps manual fallbacks", async (t) => {
  const page = await pageStandIns(options, context)
  t.after(() => page.close(context))
  const { screen, user } = page
  const query = t.mock.fn(async () => [
    { family: "Inter" },
    { family: "JetBrainsMono Nerd Font Mono" },
    { family: "JetBrainsMono Nerd Font Mono" },
  ])
  Object.assign(window, { queryLocalFonts: query })
  page.render(<Settings />)
  await user.type(await screen.findByLabelText("Code and terminals"), "FreeMono, monospace")
  assert.equal(query.mock.callCount(), 0)
  await user.click(screen.getByText("Load installed fonts"))
  await screen.findByText("2 installed font families")
  assert.equal(query.mock.callCount(), 1)
  await user.click(screen.getByLabelText("Browse fonts: Code and terminals"))
  await screen.findByRole("option", { name: "Inter" })
  await user.type(screen.getByLabelText("Search installed fonts"), "nerd")
  assert.equal(screen.queryByRole("option", { name: "Inter" }), null)
  await user.click(screen.getByRole("option", { name: "JetBrainsMono Nerd Font Mono" }))
  const code = "JetBrainsMono Nerd Font Mono, monospace"
  await screen.findByDisplayValue(code)
  assert.match(screen.getByText(/~\/roam/).style.fontFamily, /JetBrainsMono Nerd Font Mono/)
  assert.equal(page.log.calls.length, 0)
  await user.click(screen.getByRole("button", { name: "Save" }))
  await screen.findByText("Saved")
  assert.deepEqual(
    page.log.calls.map((call) => call.args),
    [{ version: 1, value: { ...Fonts.default, code } }],
  )
})

test("denied or empty font access allows a retry and manual entry", async (t) => {
  const page = await pageStandIns(options, context)
  t.after(() => page.close(context))
  const { screen, user } = page
  let denied = true
  Object.assign(window, {
    queryLocalFonts: async () => {
      if (denied) throw new DOMException("Denied", "NotAllowedError")
      return []
    },
  })
  page.render(<Settings />)
  const load = await screen.findByText("Load installed fonts")
  await user.click(load)
  await screen.findByText(/Can’t read local fonts/)
  denied = false
  await user.click(load)
  await screen.findByText(/No fonts were returned/)
  await user.type(screen.getByLabelText("Interface"), "Inter")
  await user.click(screen.getByRole("button", { name: "Save" }))
  await screen.findByText("Saved")
  assert.match(
    document.documentElement.style.getPropertyValue("--semantic-font-family-ui"),
    /Inter/,
  )
})
