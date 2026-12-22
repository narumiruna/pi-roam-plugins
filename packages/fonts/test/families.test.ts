import assert from "node:assert/strict"
import { test } from "node:test"
import { checkValue } from "@earendil-works/pi-roam/v1"
import { fontStack } from "../src/families.ts"
import { Fonts, MAX_LENGTH } from "../src/preferences.ts"

test("empty lists leave Roam's own font tokens alone", () => {
  assert.equal(fontStack("ui", ""), undefined)
  assert.equal(fontStack("code", `  , '', , "" `), undefined)
})

test("ordered local names, optional quotes, generic and Roam fallbacks", () => {
  assert.equal(
    fontStack("code", ` JetBrainsMono Nerd Font Mono, '思源等寬',, "Fira Code", monospace `),
    '"JetBrainsMono Nerd Font Mono", "思源等寬", "Fira Code", monospace, var(--primitive-font-family-mono, monospace)',
  )
})

test("CSS syntax stays inside literal font names", () => {
  assert.equal(
    fontStack("prose", `A"; color: red; /*, var(--other), x\\y`),
    String.raw`"A\"; color: red; /*", "var(--other)", "x\\y", var(--primitive-font-family-serif, serif)`,
  )
})

test("preferences require bounded strings for all three roles", () => {
  assert.equal(checkValue(Fonts.schema, Fonts.default), undefined)
  assert.ok(checkValue(Fonts.schema, { ...Fonts.default, ui: "a".repeat(MAX_LENGTH + 1) }))
  assert.ok(checkValue(Fonts.schema, { ...Fonts.default, code: 1 }))
  assert.ok(checkValue(Fonts.schema, { ui: "Inter" }))
})
