import assert from "node:assert/strict"
import { test } from "node:test"
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1"
import { pageStandIns } from "@earendil-works/pi-roam/v1/testing/page"
import { waitFor } from "@testing-library/dom"
import styles from "../src/soft-layers.module.css"
import web from "../web.tsx"

test("unloading removes only the Soft Layers scope", async (t) => {
  const page = await pageStandIns(
    { facets: [{ name: "narumiruna.soft-layers", facet: web }] },
    context,
  )
  const classes = document.documentElement.classList
  classes.add("other-plugin")
  t.after(() => classes.remove("other-plugin"))
  try {
    page.render(null)
    await waitFor(() => assert.ok(classes.contains(styles.enabled)))
  } finally {
    await page.close(context)
  }
  assert.ok(!classes.contains(styles.enabled))
  assert.ok(classes.contains("other-plugin"))
})
