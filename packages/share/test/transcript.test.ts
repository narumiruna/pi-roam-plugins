import assert from "node:assert/strict"
import { test } from "node:test"
import { INPUT_ENTRY } from "@earendil-works/pi-roam/v1/harness"
import { selection, snapshot } from "../transcript.ts"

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
    messages.map(({ preview }) => preview.id),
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
      model: [
        {
          role: "assistant",
          content: [
            text("working note"),
            {
              type: "toolCall",
              id: "call-1",
              name: "read",
              arguments: { path: "a" },
              thoughtSignature: "secret",
            },
          ],
        },
      ],
    },
    {
      id: 3,
      kind: "pi.tool-result",
      model: [
        {
          role: "toolResult",
          toolName: "read",
          toolCallId: "call-1",
          isError: false,
          content: [text("output")],
          details: { token: "secret" },
        },
      ],
    },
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
            { ...text("Hi"), textSignature: "secret" },
            { type: "image" },
            text("there"),
          ],
        },
      ],
    },
    { id: 7, kind: "pi.user", model: [{ role: "user", content: [{ type: "image" }] }] },
  ]
  const rows = await snapshot(async () => ({
    items: items.map((item) => ({
      ...item,
      model: item.model.map((message) => ({ ...message, timestamp: item.id * 1000 })),
    })),
    more: false,
  }))
  const preview = rows.map((row) => row.preview)
  assert.deepEqual(preview, [
    { id: 1, role: "user", text: "<sender>字 @file" },
    { id: 2, role: "tools", text: 'working note\n\nread {\n  "path": "a"\n}\n\nread:\noutput' },
    { id: 6, role: "assistant", text: "Hi\n\nthere" },
  ])
  const all = selection(rows, preview)
  assert.ok(all)
  assert.deepEqual(
    all.map(({ message, parentId }) => [message.role, parentId]),
    [
      ["user", null],
      ["assistant", "1"],
      ["toolResult", "2"],
      ["assistant", "3"],
    ],
  )
  assert.doesNotMatch(
    JSON.stringify(all),
    /secret|hidden|file contents|chat digest|sender block|image/,
  )
  const subset = selection(rows, [preview[2], preview[0]])
  assert.ok(subset)
  assert.deepEqual(
    subset.map(({ id, parentId }) => [id, parentId]),
    [
      ["1", null],
      ["6", "1"],
    ],
  )
  assert.equal(subset[1].timestamp, new Date(6000).toISOString())
  assert.equal(selection(rows, [{ ...preview[1], text: "before tool returned" }]), undefined)
})

test("fails instead of sharing incomplete history if an earlier page cannot be read", async () => {
  await assert.rejects(
    snapshot(async () => ({ items: [], more: true })),
    /invalid transcript page/,
  )
})
