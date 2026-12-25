import assert from "node:assert/strict"
import { it } from "node:test"
import { fileURLToPath } from "node:url"
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1"
import {
  TEST_MODEL_PROVIDER,
  type TestHarness,
  testHarness,
  testServer,
} from "@earendil-works/pi-roam/v1/testing"
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker"
import { Shows } from "@earendil-works/pi-roam/v1/worker/harness"
import type { Group } from "../src/model.ts"

const root = fileURLToPath(new URL("../", import.meta.url))
const options = [
  { name: "Index", score: 72, benefit: "Compact", tradeoff: "Setup" },
  { name: "Tabs", score: 94, benefit: "Visible", tradeoff: "Width" },
]
const groups = [
  { name: "Layout", question: "Where?", mode: "single", options },
  { name: "Tools", question: "Which?", mode: "multiple", options },
]

async function run(h: TestHarness, code: string) {
  h.respond([
    fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
    fauxAssistantMessage([fauxText("Done.")]),
  ])
  assert.equal((await h.ask("Pick ideas", context)).status, "done")
  const result = h.results().at(-1)
  assert.ok(result && !result.isError, result?.text)
  return JSON.parse(result.text.slice(result.text.indexOf("{")))
}

it("creates and opens a ranked picker, replaces only the requested round and survives a worker restart", async (t) => {
  const server = await testServer({ plugins: [root, TEST_MODEL_PROVIDER] }, context)
  t.after(() => server.close(context))
  const h = await testHarness(server, { plugins: [root] }, context)
  const shown: string[] = []
  try {
    const tools = "tools.narumiruna__idea_picker__picker__"
    const { picker, before, after } = (await h.host.root(async (ctx) => {
      const shows = await ctx.get(Shows, {})
      await shows.shown.on(({ value }) => shown.push(value.thing), ctx)
      return run(
        h,
        `
        const {picker} = await ${tools}present(${JSON.stringify({ name: "Choose", groups })})
        const before = await ${tools}read({picker})
        await ${tools}replace({picker,group:"B",round:1,options:${JSON.stringify(options.map((o) => ({ ...o, name: `${o.name} 2` })))}})
        const after = await ${tools}read({picker})
        return {picker,before:before.groups,after:after.groups}
      `,
      )
    }, context)) as { picker: string; before: Group[]; after: Group[] }
    assert.deepEqual(shown, [picker, picker])
    assert.deepEqual(
      before[0]?.options.map((o) => [o.id, o.score]),
      [
        ["A1", 94],
        ["A2", 72],
      ],
    )
    assert.deepEqual(before[0], after[0])
    assert.deepEqual(
      after[1]?.options.map((o) => o.id),
      ["B3", "B4"],
    )
    assert.equal(after[1]?.round, 2)
    await h.restart(context)
    const current = await run(
      h,
      `
      const picker=${JSON.stringify(picker)}
      const update={picker,group:'B',round:1,options:${JSON.stringify(options)}}
      const errors = []
      for (const candidate of [
        update,
        {...update, group:'Z'},
        {...update, round:2, options:[update.options[0],update.options[0]]},
      ]) {
        try { await ${tools}replace(candidate) } catch (error) { errors.push(String(error)) }
      }
      return {errors, ...await ${tools}read({picker})}
    `,
    )
    assert.equal(current.errors.length, 3)
    assert.match(current.errors[0], /already changed/)
    assert.match(current.errors[1], /Unknown group/)
    assert.match(current.errors[2], /distinct name/)
    assert.deepEqual(current.groups, after)
  } finally {
    await h.close(context)
  }
})
