import assert from "node:assert/strict"
import { test } from "node:test"
import { INPUT_ENTRY } from "@earendil-works/pi-roam/v1/harness"
import { snapshot } from "../transcript.ts"

const text = (text: string) => ({ type: "text", text })

test("pages backwards, keeping the first page's cutoff and chronological order", async () => {
  const log = Array.from({ length: 204 }, (_, i) => ({
    id: i * 2 + 1,
    kind: "pi.user",
    model: [{ role: "user", content: `Message ${i}` }],
  }))
  const original = log.map(({ id }) => id)
  const messages = await snapshot(async ({ limit, order, maxEntry }) => {
    assert.equal(order, "descending")
    assert.equal(limit, 100)
    const matching = log.filter(({ id }) => maxEntry === undefined || id <= maxEntry)
    log.push({ id: 999, kind: "pi.user", model: [{ role: "user", content: "New message" }] })
    return { items: matching.slice(-limit), more: matching.length > limit }
  })
  assert.deepEqual(
    messages.map(({ id }) => id),
    original,
  )
})

test("uses the person's original words, not the model context or private steps", async () => {
  const model = [
    {
      role: "user",
      content: [
        text("sender block"),
        text("chat digest"),
        text("<sender>字 @file"),
        text("file contents"),
      ],
    },
  ]
  const items = [
    {
      id: 1,
      kind: INPUT_ENTRY,
      data: { author: { kind: "person" }, chat: { messages: 1 }, mentions: [{ blocks: 1 }] },
      model,
    },
    {
      id: 2,
      kind: "pi.assistant",
      model: [{ role: "assistant", content: [text("working note"), { type: "toolCall" }] }],
    },
    { id: 3, kind: "pi.tool-result", model },
    { id: 4, kind: "pi.compaction", model },
    { id: 5, kind: INPUT_ENTRY, data: { author: { kind: "agent" } }, model },
    {
      id: 6,
      kind: "pi.assistant",
      model: [
        {
          role: "assistant",
          content: [
            { type: "thinking", thinking: "hidden" },
            text("Hi"),
            { type: "image" },
            text("there"),
          ],
        },
      ],
    },
    { id: 7, kind: "pi.user", model: [{ role: "user", content: [{ type: "image" }] }] },
  ]
  assert.deepEqual(await snapshot(async () => ({ items, more: false })), [
    { id: 1, role: "user", text: "<sender>字 @file" },
    { id: 6, role: "assistant", text: "Hi\n\nthere" },
  ])
})

test("fails instead of sharing incomplete history if an earlier page cannot be read", async () => {
  await assert.rejects(
    snapshot(async () => ({ items: [], more: true })),
    /invalid transcript page/,
  )
})
