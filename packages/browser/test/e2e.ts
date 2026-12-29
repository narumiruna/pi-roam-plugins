import assert from "node:assert/strict"
import { once } from "node:events"
import { createServer } from "node:http"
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
import { chromium, type Page } from "playwright"

const root = resolve(import.meta.dirname, "..")

// Only the model is scripted. Its calls go through code mode, the session worker and the plugin's server facet.
async function session(server: TestServer, url: string) {
  const user = await owner(server, context)
  const by = { kind: "person", person: user.person } as const
  const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context)
  const click = callAnswer("codemode", {
    code: `return await tools.narumiruna__browser__tools__click({selector:"#hero"})`,
  })
  const provider = await testModelProvider(
    server,
    {
      workspace: pi,
      by: user,
      script: [
        callAnswer("codemode", {
          code: `return await tools.narumiruna__browser__tools__navigate({url:${JSON.stringify(url)}})`,
        }),
        "Navigation complete",
        click,
        "First attempt complete",
        click,
        "Second attempt complete",
        "Feedback received",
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
        label: "browser test",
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

async function ask(page: Page, message: string, reply: string) {
  await page.getByRole("textbox", { name: "Message", exact: true }).fill(message)
  await page.getByRole("button", { name: "Send", exact: true }).click()
  await page.getByText(reply, { exact: true }).waitFor()
}

async function waitForFit(page: Page) {
  await page.waitForFunction(() => {
    const image = document.querySelector<HTMLImageElement>('img[alt="Browser page"]')
    const stage = image?.parentElement?.parentElement?.parentElement
    return (
      stage &&
      image &&
      stage.clientWidth > 0 &&
      image.naturalWidth === stage.clientWidth &&
      image.naturalHeight === stage.clientHeight
    )
  })
}

it("opens an agent-controlled browser beside chat, shares it, pauses Pi and stages page feedback", async (t) => {
  let probes = 0
  const site = createServer((request, response) => {
    if (request.url === "/probe") {
      probes++
      response.end("ok")
      return
    }
    response.setHeader("Content-Type", "text/html")
    response.end(
      `<!doctype html><title>Fixture</title><a id="hero" style="position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);width:160px;height:56px;background:#0ae" ${request.url === "/review" ? `onclick="fetch('/probe')"` : `href="/review"`}>Review this</a>
      <p class="intro" style="position:fixed;top:20%;left:10%;width:80%;height:76.78125px;margin:0">Example paragraph</p>`,
    )
  })
  site.listen(0, "127.0.0.1")
  await once(site, "listening")
  t.after(() => site[Symbol.asyncDispose]())
  const address = site.address()
  assert(address && typeof address !== "string")
  const url = `http://127.0.0.1:${address.port}`
  const server = await testServer({ plugins: [root, TEST_MODEL_PROVIDER], idleMs: 60_000 }, context)
  try {
    const origin = `http://127.0.0.1:${server.port}`
    await using browser = await chromium.launch({ channel: "chromium" })
    const { token, path } = await session(server, url)
    const page = await browser.newPage({
      viewport: { width: 1600, height: 1000 },
      storageState: {
        cookies: [],
        origins: [{ origin, localStorage: [{ name: SIGN_IN_STORAGE, value: token }] }],
      },
    })
    page.setDefaultTimeout(15_000)
    await page.goto(origin + path)

    await ask(page, "Open the fixture", "Navigation complete")
    await page.getByRole("tab", { name: "Browser" }).waitFor()
    const screen = page.getByRole("application", { name: "Interactive browser" })
    await waitForFit(page)
    const before = await screen.boundingBox()
    await page.setViewportSize({ width: 1330, height: 800 })
    await waitForFit(page)
    const after = await screen.boundingBox()
    assert.notEqual(before?.height, after?.height)
    await page.getByRole("button", { name: "Add to favorites" }).click()
    await screen.click()
    await page.locator(`input[aria-label="Address"][value="${url}/review"]`).waitFor()

    // Run the same script before and after Resume; the fixture records the real side effect.
    const resume = page.getByRole("button", { name: "Resume" })
    assert.equal(await resume.count(), 0)
    await page.getByRole("button", { name: "Pause Pi" }).click()
    await resume.waitFor()
    await ask(page, "Click while paused", "First attempt complete")
    assert.equal(probes, 0)
    await resume.click()
    await resume.waitFor({ state: "hidden" })
    await ask(page, "Click after resume", "Second attempt complete")
    assert.equal(probes, 1)

    await page.getByRole("button", { name: "Developer tools" }).click()
    await page.getByRole("button", { name: "Network", exact: true }).click()
    await page
      .locator("pre")
      .filter({ hasText: `${url}/probe` })
      .waitFor()
    await page.getByRole("button", { name: "Developer tools" }).click()
    const responsive = page.getByRole("button", { name: "Responsive mode" })
    await responsive.click()
    await page.getByRole("button", { name: "Mobile", exact: true }).click()
    await page.getByText("390 × 844", { exact: true }).waitFor()
    await responsive.click()
    await page.waitForFunction(
      () =>
        document.querySelector<HTMLImageElement>('img[alt="Browser page"]')?.naturalWidth === 390,
    )
    const annotate = page.getByRole("button", { name: "Annotate" })
    await annotate.click()
    await screen.hover()
    const hover = page.getByText("a#hero 160 × 56", { exact: true })
    await hover.waitFor()
    await page.keyboard.press("Escape")
    await hover.waitFor({ state: "hidden" })
    assert.equal(await annotate.getAttribute("aria-pressed"), "false")
    await annotate.click()
    // The hint panel resizes the screencast. Measure it once the new layout is stable.
    await screen.hover({ trial: true })
    const box = await screen.boundingBox()
    assert.ok(box)
    const paragraph = { position: { x: box.width / 2, y: box.height / 4 } }
    await screen.hover(paragraph)
    await page.getByText("p.intro 312 × 77", { exact: true }).waitFor()
    await screen.click(paragraph)
    await page.locator("code", { hasText: "p.intro" }).waitFor()
    const comment = "Improve the hero contrast"
    const field = page.getByRole("textbox", { name: "Comment", exact: true })
    await field.fill(comment)
    await screen.hover()
    await hover.waitFor()
    await screen.click()
    await page.waitForFunction(
      () =>
        document.querySelector<HTMLImageElement>('img[alt="Selected area"]')?.naturalWidth === 160,
    )
    assert.equal(await field.inputValue(), comment)
    assert.equal(probes, 1)
    await page.getByRole("button", { name: "Save comment" }).click()
    const transcript = page.getByRole("region", { name: "Conversation" })
    assert.equal(await transcript.getByText(comment).count(), 0)
    await page.getByRole("button", { name: "Send to Pi" }).click()
    await transcript.getByText("Feedback received", { exact: true }).waitFor()
    const sent = transcript.getByRole("article", { name: "You" }).filter({ hasText: comment })
    assert.match(await sent.innerText(), /#hero/)
    assert.match(await sent.innerText(), /"width":390,"height":844/)
    await sent.getByRole("button", { name: /browser-1\.jpg/ }).waitFor()
    await responsive.click()
    await page.getByRole("button", { name: "Fit pane" }).click()
    await responsive.click()
    await waitForFit(page)

    // Only the person's lists, not the Chromium profile, survive closing the last tab.
    await page.getByRole("button", { name: "Close Fixture" }).click()
    await page.getByText("Browse with Pi", { exact: true }).waitFor()
    await page.reload()
    await page.getByRole("button", { name: "History", exact: true }).click()
    const history = page.getByRole("form", { name: "History" })
    await history.getByText(`${url}/review`, { exact: true }).waitFor()
    await history.getByText(`${url}/`, { exact: true }).waitFor()
    await page.getByRole("button", { name: "Favorites", exact: true }).click()
    await page
      .getByRole("form", { name: "Favorites" })
      .getByText(`${url}/`, { exact: true })
      .click()
    await waitForFit(page)
    await page.getByRole("button", { name: "Remove from favorites" }).waitFor()
    assert.deepEqual(server.errors, [])
    assert.deepEqual(server.pageErrors, [])
  } finally {
    await server.close(context)
  }
})

it("on a phone, a swipe scrolls the page, a tap clicks and a pinch zooms, without selecting text", async (t) => {
  const reports: { y: number; selected: string; clicks: number }[] = []
  const site = createServer((request, response) => {
    const { searchParams, pathname } = new URL(request.url ?? "/", "http://site")
    if (pathname === "/report") {
      reports.push(JSON.parse(searchParams.get("state") ?? "{}"))
      response.end()
      return
    }
    response.setHeader("Content-Type", "text/html")
    response.end(`<!doctype html><meta name="viewport" content="width=device-width"><title>Fixture</title>
<body style="margin:0;font:20px sans-serif">${"<p>Some text to read on a long page.</p>".repeat(200)}
<script>
let clicks = 0;
const report = () => fetch("/report?state=" + encodeURIComponent(JSON.stringify({ y: scrollY, selected: String(getSelection()), clicks })));
addEventListener("scroll", report);
addEventListener("click", () => { clicks++; report(); });
document.addEventListener("selectionchange", report);
</script>`)
  })
  site.listen(0, "127.0.0.1")
  await once(site, "listening")
  t.after(() => site[Symbol.asyncDispose]())
  const address = site.address()
  assert(address && typeof address !== "string")
  const url = `http://127.0.0.1:${address.port}`
  const server = await testServer({ plugins: [root, TEST_MODEL_PROVIDER], idleMs: 60_000 }, context)
  try {
    const origin = `http://127.0.0.1:${server.port}`
    await using browser = await chromium.launch({ channel: "chromium" })
    const { token, path } = await session(server, url)
    const page = await browser.newPage({
      viewport: { width: 412, height: 915 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
      storageState: {
        cookies: [],
        origins: [{ origin, localStorage: [{ name: SIGN_IN_STORAGE, value: token }] }],
      },
    })
    page.setDefaultTimeout(15_000)
    await page.goto(origin + path)
    await ask(page, "Open the fixture", "Navigation complete")
    await page.getByRole("tab", { name: "Browser" }).tap()
    const screen = page.getByRole("application", { name: "Interactive browser" })
    await waitForFit(page)
    const box = await screen.boundingBox()
    assert.ok(box)
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    const touches = await page.context().newCDPSession(page)
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", ...points: [number, number][]) =>
      touches.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: points.map(([x, y], id) => ({ x, y, id })),
      })
    const until = async (what: string, done: () => boolean | Promise<boolean>) => {
      for (let tries = 0; !(await done()); tries++) {
        assert.ok(tries < 100, `${what}: ${JSON.stringify(reports.at(-1))}`)
        await page.waitForTimeout(50)
      }
    }

    await touch("touchStart", [x, y + 150])
    for (let moved = 15; moved <= 300; moved += 15) {
      await touch("touchMove", [x, y + 150 - moved])
      await page.waitForTimeout(8)
    }
    await touch("touchEnd")
    await until("scrolled", () => (reports.at(-1)?.y ?? 0) > 250)
    assert.ok(reports.every(({ selected, clicks }) => selected === "" && clicks === 0))

    await page.waitForTimeout(1500)
    await touch("touchStart", [x, y])
    await touch("touchEnd")
    await until("clicked", () => reports.at(-1)?.clicks === 1)

    const width = async () => (await screen.boundingBox())?.width ?? 0
    const scrolled = reports.at(-1)?.y
    await touch("touchStart", [x - 40, y], [x + 40, y])
    for (let spread = 50; spread <= 120; spread += 10)
      await touch("touchMove", [x - spread, y], [x + spread, y])
    await touch("touchEnd")
    await until("zoomed", async () => (await width()) > box.width * 2.5)
    assert.equal(reports.at(-1)?.y, scrolled)
    // Magnified, a finger looks around this page before it scrolls the remote one.
    await touch("touchStart", [x, y])
    await touch("touchMove", [x + 30, y])
    await touch("touchMove", [x + 60, y + 40])
    await page.waitForTimeout(100)
    await touch("touchEnd")
    await page.waitForTimeout(300)
    assert.equal(reports.at(-1)?.y, scrolled)

    assert.deepEqual(server.errors, [])
    assert.deepEqual(server.pageErrors, [])
  } finally {
    await server.close(context)
  }
})
