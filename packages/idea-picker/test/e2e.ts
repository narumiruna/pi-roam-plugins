import assert from "node:assert/strict"
import { resolve } from "node:path"
import { it } from "node:test"
import { BACKGROUND_CONTEXT as context, SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1"
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding"
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server"
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in"
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions"
import {
  callAnswer,
  ids,
  owner,
  TEST_MODEL_PROVIDER,
  type TestServer,
  targetPath,
  testModelProvider,
  testServer,
} from "@earendil-works/pi-roam/v1/testing"
import { chromium } from "playwright"

const root = resolve(import.meta.dirname, "..")
const options = [
  {
    name: "Bookmarks",
    score: 93,
    benefit: "Return to a saved answer in one click.",
    tradeoff: "You organize your own bookmarks.",
  },
  {
    name: "Search",
    score: 86,
    benefit: "Search across conversations.",
    tradeoff: "Broad queries can return too many results.",
  },
  {
    name: "Daily digest",
    score: 77,
    benefit: "Collect today's decisions automatically.",
    tradeoff: "Summaries can miss details.",
  },
]
const groups = [
  {
    name: "Direction",
    question: "Which Roam plugin should we build next?",
    mode: "single",
    options,
  },
  {
    name: "Features",
    question: "Which features should we add?",
    mode: "multiple",
    options: options.slice(0, 2),
  },
]

// Only the model is scripted. Its calls go through code mode, the session worker and the plugin's server facet.
async function session(server: TestServer) {
  const user = await owner(server, context)
  const by = { kind: "person", person: user.person } as const
  const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context)
  const provider = await testModelProvider(
    server,
    {
      workspace: pi,
      by: user,
      script: [
        callAnswer("codemode", {
          code: `const {picker}=await tools.narumiruna__idea_picker__picker__present(${JSON.stringify({ name: "Next plugin", groups })})
                 store("picker", picker)
                 return {picker}`,
        }),
        "Please pick an idea.",
        "Preferences received.",
        callAnswer("codemode", {
          code: `return await tools.narumiruna__idea_picker__picker__replace({
            picker: load("picker"), group: "B", round: 1, options: ${JSON.stringify(options.slice(1))}
          })`,
        }),
        "Updated features.",
      ],
    },
    context,
  )
  return server.host.root(async (ctx) => {
    const things = await ctx.get(Things, {})
    const { workspace: project } = await makeWorkspace(
      things,
      Project,
      { workspace: pi, name: "Test project", input: { folder: server.home, private: true }, by },
      ctx,
    )
    const { workspace } = await makeWorkspace(
      things,
      SessionWorkspace,
      {
        workspace: project,
        name: "Test session",
        input: { shared: false, model: { provider, model: ids.model("faux-1"), thinking: "off" } },
        by,
      },
      ctx,
    )
    const { token } = await (await ctx.get(SignIns, {})).issue(
      {
        person: user.person,
        name: user.name,
        provider: "test",
        subject: user.person,
        label: "picker test",
        kind: "browser",
      },
      ctx,
    )
    return {
      token,
      path: targetPath(
        [pi, project, workspace],
        { kind: "workspace", workspace },
        { kind: "app", app: CodingApp },
      ),
    }
  }, context)
}

it("opens beside chat, restores private choices and refreshes a requested group after confirmation", async () => {
  const server = await testServer({ plugins: [root, TEST_MODEL_PROVIDER], idleMs: 60_000 }, context)
  try {
    const origin = `http://127.0.0.1:${server.port}`
    await using browser = await chromium.launch({ channel: "chromium" })
    const { token, path } = await session(server)
    const page = await browser.newPage({
      colorScheme: "dark",
      viewport: { width: 1200, height: 610 },
      storageState: {
        cookies: [],
        origins: [{ origin, localStorage: [{ name: SIGN_IN_STORAGE, value: token }] }],
      },
    })
    page.setDefaultTimeout(15_000)
    await page.goto(origin + path)

    const errors: string[] = []
    page.on("pageerror", (e) => errors.push(e.message))
    await page.getByRole("textbox", { name: "Message", exact: true }).fill("Show ideas")
    await page.getByRole("button", { name: "Send", exact: true }).click()
    await page.getByText("Please pick an idea.", { exact: true }).waitFor()
    const radio = page.getByRole("radio", { name: "A1 Bookmarks" })
    await radio.waitFor({ state: "attached" })
    assert.equal(await radio.isChecked(), false)
    assert.equal(
      await page.locator("[data-coding-area]").getAttribute("data-coding-area"),
      "transcript",
    )
    const review = page.getByRole("button", { name: "Review", exact: true })
    const box = await review.boundingBox()
    assert.ok(box && box.y + box.height <= 610, "Review stays visible even when the cards scroll")
    await page.locator("label").filter({ has: radio }).click()
    assert.ok(await radio.isChecked())
    await page.getByRole("button", { name: "Close Next plugin" }).click()
    await radio.waitFor({ state: "detached" })
    await page.reload()
    await page.getByRole("button", { name: "Open Next plugin" }).click()
    await radio.waitFor({ state: "attached" })
    assert.ok(await radio.isChecked())
    await page.getByRole("tab", { name: /Features/ }).click()
    for (const name of ["B1 Bookmarks", "B2 Search"]) {
      const checkbox = page.getByRole("checkbox", { name })
      await page.locator("label").filter({ has: checkbox }).click()
    }
    await review.click()
    const confirm = page.getByRole("button", { name: "Confirm and send" })
    await confirm.waitFor()
    assert.equal(await page.getByText("Preferences received.", { exact: true }).count(), 0)
    await confirm.click()
    await page.getByText("Preferences received.", { exact: true }).waitFor()
    await page.getByText("Sent to the original conversation.").waitFor()
    await page.getByRole("button", { name: "Back", exact: true }).click()
    await page.getByRole("button", { name: "New ideas" }).click()
    await page
      .getByRole("textbox", { name: /should the next ideas/ })
      .fill("More automatic suggestions")
    await review.click()
    await confirm.click()
    await page.getByText("Updated features.", { exact: true }).waitFor()
    const next = page.getByRole("checkbox", { name: "B3 Search" })
    await next.waitFor({ state: "attached" })
    assert.equal(await next.isChecked(), false)
    await page.getByRole("tab", { name: /Direction/ }).click()
    assert.ok(await radio.isChecked())
    assert.deepEqual(errors, [])
  } finally {
    await server.close(context)
  }
})
