import assert from "node:assert/strict"
import { resolve } from "node:path"
import { test } from "node:test"
import { BACKGROUND_CONTEXT as context, SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1"
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding"
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server"
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in"
import {
  owner,
  TEST_MODEL_PROVIDER,
  targetPath,
  testModelProvider,
  testServer,
} from "@earendil-works/pi-roam/v1/testing"
import { chromium } from "playwright"

test("Coding keeps the themed composer and its controls from New through a reopened chat", async () => {
  const root = resolve(import.meta.dirname, "..")
  const server = await testServer({ plugins: [root, TEST_MODEL_PROVIDER] }, context)
  try {
    const user = await owner(server, context)
    const pi = await server.host.root(
      async (ctx) => (await ctx.get(Things, {})).pi({}, ctx),
      context,
    )
    await testModelProvider(
      server,
      { workspace: pi, by: user, script: ["Message received.", "Second message received."] },
      context,
    )
    const { project, token } = await server.host.root(async (ctx) => {
      const { workspace } = await makeWorkspace(
        await ctx.get(Things, {}),
        Project,
        {
          workspace: pi,
          name: "A long project name that wraps on a narrow screen",
          input: { folder: server.home, private: true },
          by: { kind: "person", person: user.person },
        },
        ctx,
      )
      const { token } = await (await ctx.get(SignIns, {})).issue(
        {
          person: user.person,
          name: user.name,
          provider: "test",
          subject: user.person,
          label: "Soft Layers test",
          kind: "browser",
        },
        ctx,
      )
      return { project: workspace, token }
    }, context)
    const origin = `http://127.0.0.1:${server.port}`
    const path = targetPath(
      [pi, project],
      { kind: "workspace", workspace: project },
      { kind: "app", app: CodingApp },
    )
    await using browser = await chromium.launch({ channel: "chromium" })
    const page = await browser.newPage({
      storageState: {
        cookies: [],
        origins: [{ origin, localStorage: [{ name: SIGN_IN_STORAGE, value: token }] }],
      },
    })
    page.setDefaultTimeout(15_000)
    await page.goto(origin + path)
    const start = page.locator("[data-coding-start-composer]")
    const field = start.locator("[data-composer-field]")
    const prompt = field.locator("[data-message]")
    const send = field.locator("[data-composer-send]")
    await start.locator("[data-providers-model-trigger]").click()
    await page.locator("[data-providers-model=faux-thinking]").click()
    await start.locator("[data-providers-thinking]").waitFor()
    await page.locator("[data-coding-rail] [data-coding-row][data-active]").waitFor()
    assert.ok(await send.isDisabled())
    const radius = await field.evaluate((node) => getComputedStyle(node).borderRadius)
    assert.equal(radius, "18px")
    assert.notEqual(await field.evaluate((node) => getComputedStyle(node).boxShadow), "none")
    const colors = new Map<string, string>()
    for (const colorScheme of ["dark", "light"] as const) {
      await page.emulateMedia({ colorScheme })
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 800 })
        await page.locator(`[data-coding-app=${width < 768 ? "phone" : "desktop"}]`).waitFor()
        for (const key of [
          "coding-where",
          "coding-start-change-folder",
          "coding-start-reset",
          "composer-attach",
          "composer-send",
          "providers-model-trigger",
          "providers-thinking",
          "onboarding-show-around",
        ]) {
          const box = await start.locator(`[data-${key}]`).boundingBox()
          assert.ok(box && box.x >= 0 && box.x + box.width <= width, `${key} fits at ${width}px`)
        }
        // On desktop the field intentionally extends past the text column, not the screen.
        const screen = page.locator("[data-coding-project]")
        assert.ok(
          await screen.evaluate((node) => node.scrollWidth <= node.clientWidth),
          `no horizontal scroll at ${width}px`,
        )
      }
      colors.set(
        colorScheme,
        await field.evaluate((node) => getComputedStyle(node).backgroundColor),
      )
    }
    assert.notEqual(colors.get("light"), colors.get("dark"))
    await prompt.fill("Hello")
    await send.click()
    await page.getByText("Message received.", { exact: true }).waitFor()
    await start.waitFor({ state: "detached" })
    const chat = page.locator("[data-coding-session]")
    const dock = chat.locator("[data-main-foot]")
    const sessionField = dock.locator("[data-composer-field]")
    assert.equal(await sessionField.evaluate((node) => getComputedStyle(node).borderRadius), radius)

    await page.reload()
    const answer = chat.getByText("Message received.", { exact: true })
    const quote = chat.locator("[data-transcript-answer-foot] [data-transcript-quote]")
    await answer.waitFor()
    await quote.waitFor()
    await dock.locator("[data-figure=context]").waitFor()
    const cdp = await page.context().newCDPSession(page)
    for (const [colorScheme, width] of [
      ["dark", 320],
      ["light", 1280],
    ] as const) {
      await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: width < 768 })
      await page.emulateMedia({ colorScheme })
      await page.setViewportSize({ width, height: 800 })
      await page.locator(`[data-coding-app=${width < 768 ? "phone" : "desktop"}]`).waitFor()
      const quoteBox = await quote.boundingBox()
      assert.ok(quoteBox)
      assert.ok(
        await answer.evaluate(
          (node, x) => {
            const { bottom } = node.getBoundingClientRect()
            return node.contains(document.elementFromPoint(x, bottom - 2))
          },
          quoteBox.x + quoteBox.width / 2,
        ),
        `the Quote button must not intercept presses on the last line at ${width}px`,
      )
      const tab = chat.locator(
        width < 768 ? '[data-coding-chip="transcript"]' : '[data-pane-tab="transcript"]',
      )
      const edge = await tab.evaluate((node) => {
        const style = getComputedStyle(node, "::before")
        return [
          style.borderTopLeftRadius,
          style.borderBottomLeftRadius,
          style.borderBottomWidth,
          style.bottom,
        ]
      })
      assert.deepEqual(
        edge,
        ["8px", "0px", "0px", "0px"],
        "the active tab meets the pane without a bottom edge",
      )
      for (const key of [
        "composer-attach",
        "composer-send",
        "providers-model-trigger",
        "providers-thinking",
      ]) {
        const box = await dock.locator(`[data-${key}]`).boundingBox()
        assert.ok(box && box.x >= 0 && box.x + box.width <= width, `chat ${key} fits at ${width}px`)
      }
      const style = await sessionField.evaluate((node) => {
        const { borderRadius, backgroundColor, boxShadow } = getComputedStyle(node)
        return { borderRadius, backgroundColor, boxShadow }
      })
      assert.equal(style.borderRadius, radius)
      assert.equal(style.backgroundColor, colors.get(colorScheme))
      assert.notEqual(style.boxShadow, "none")
    }
    await sessionField.locator("[data-message]").fill("Follow-up")
    assert.ok(await sessionField.evaluate((node) => node.matches(":focus-within")))
    await sessionField.locator("[data-composer-send]").click()
    await chat.getByText("Second message received.", { exact: true }).waitFor()
    const nested = page.locator('[data-coding-item-of="place"] [data-coding-level]').first()
    assert.equal(
      await nested.evaluate((node) => getComputedStyle(node, "::before").pointerEvents),
      "none",
    )
  } finally {
    await server.close(context)
  }
})
