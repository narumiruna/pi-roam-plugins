import assert from "node:assert/strict"
import { test } from "node:test"
import { allow, constant, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1"
import { ids, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing"
import { pageStandIns } from "@earendil-works/pi-roam/v1/testing/page"
import { useRegistry } from "@earendil-works/pi-roam/v1/web"
import {
  SessionCommands,
  SessionParts,
  SessionSideProvider,
} from "@earendil-works/pi-roam/v1/web/transcript"
import { useState } from "react"
import { type Report, Usage } from "../src/own.ts"
import usageWeb from "../web.tsx"

const target = { session: ids.session("test"), conversation: ROOT_CONVERSATION }
const pageOptions = {
  as: { person: ids.person("owner"), name: "Owner", owner: true },
  builtIns: ["commands", "things", "transcript", "mentions", "preferences"],
  facets: [{ name: "narumiruna.usage", facet: usageWeb }],
}

function Session() {
  const [opened, setOpened] = useState("")
  const part = useRegistry(SessionParts)?.find((p) => p.part === opened)
  if (part?.slot === "side") {
    assert.equal(part.placement, "beside")
    assert.equal(part.opens, "menu")
  }
  return (
    <SessionSideProvider
      value={{
        area: "test",
        open: (token: string | { part: string }) => {
          if (typeof token !== "string") setOpened(token.part)
        },
      }}
    >
      <SessionCommands {...target} />
      {part?.slot === "side" && <part.component {...target} piece={[]} onPiece={() => {}} />}
    </SessionSideProvider>
  )
}

test("Ctrl+K finds Usage by its plugin name in Traditional Chinese", async (t) => {
  const page = await pageStandIns({ ...pageOptions, language: "zh-Hant" }, context)
  t.after(() => page.close(context))
  page.render(<Session />)
  await page.user.keyboard("{Control>}k{/Control}")
  await page.user.keyboard("Usage")
  assert.equal(page.screen.getByRole("combobox").getAttribute("value"), "Usage")
  await page.screen.findByText("Usage：查看 Codex 用量與歷史紀錄")
})

test("opens from the command menu, switches units and dates locally and refreshes both sections", async (t) => {
  let calls = 0
  const history = Promise.withResolvers<void>()
  const page = await pageStandIns(
    {
      ...pageOptions,
      serve: [
        {
          serve(host) {
            host.serve(
              Usage,
              ({ session }, _principal, _admitted, self) => {
                assert.equal(session, target.session)
                const report = self.writable<Report>({})
                return {
                  report: self.derive([report], ([value]) => value),
                  refresh: async () => {
                    ++calls
                    const limits: Report["limits"] = [
                      { period: "fiveHours", used: 32, resetAt: Date.now() + 7200000 },
                      { period: "weekly", used: 94, resetAt: Date.now() - 100 },
                    ]
                    report.set({ limits })
                    if (calls === 1) {
                      await history.promise
                      report.set({
                        limits,
                        checkedAt: Date.now(),
                        history: [1, 0, null, 20, 3, 12, 5].map((turns, i) => ({
                          date: `2026-01-0${i + 1}`,
                          turns,
                        })),
                      })
                    } else if (calls === 2)
                      report.set({ limits, history: "unavailable", checkedAt: Date.now() })
                    else report.set({ problem: "login" })
                    return null
                  },
                }
              },
              { admit: () => constant(allow({})) },
            )
          },
        },
      ],
    },
    context,
  )
  t.after(() => {
    history.resolve()
    return page.close(context)
  })
  const { screen, user } = page
  page.render(<Session />)
  await user.keyboard("{Control>}k{/Control}")
  await user.keyboard("Usage")
  assert.equal(screen.getByRole("combobox").getAttribute("value"), "Usage")
  await user.click(await screen.findByText("Usage: check Codex limits and history"))
  const button = (name: RegExp | string) => screen.getByRole("button", { name })
  await screen.findByText("68%")
  assert.ok(screen.getByText("6%"))
  assert.ok(button("Refresh usage").hasAttribute("disabled"))
  assert.ok(screen.getByText("↻ 2h 0m"))
  assert.ok(screen.getByText(/Reset due/))
  history.resolve()
  await screen.findByText("5 messages")
  assert.equal(screen.getAllByRole("button", { name: /UTC/ }).length, 7)
  assert.ok(screen.getByText("41"))
  assert.ok(screen.getByText(/6 of 7 days/))
  await user.click(button(/Jan 2 UTC/))
  assert.ok(screen.getByText("0 messages"))
  await user.click(button(/Jan 3 UTC/))
  assert.ok(screen.getByText("No data"))
  await user.click(button("Used"))
  assert.ok(screen.getByText("32%"))
  assert.ok(screen.getByText("94%"))
  await user.click(button(/Reset countdown/))
  assert.equal(screen.queryByText("↻ 2h 0m"), null)
  assert.equal(calls, 1)
  await user.click(button("Refresh usage"))
  await screen.findByText(/history isn’t available/)
  assert.ok(screen.getByText("32%"))
  assert.equal(screen.queryByText("41"), null)
  await user.click(button("Refresh usage"))
  await screen.findByText(/Sign in to OpenAI Codex/)
  assert.equal(screen.queryByText("32%"), null)
  assert.equal(calls, 3)
})
