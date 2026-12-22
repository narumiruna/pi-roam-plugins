import assert from "node:assert/strict"
import { test } from "node:test"
import { INPUT_ENTRY } from "@earendil-works/pi-roam/v1/harness"
import { selection, snapshot } from "../src/transcript.ts"

const text = (text: string) => ({ type: "text", text })

test("pages backwards, keeping the first page's cutoff and chronological order", async () => {
  const log = Array.from({ length: 204 }, (_, i) => ({
    id: i * 2 + 1,
    kind: "pi.user",
    model: [{ role: "user", content: `Message ${i}` }],
  }))
  const original = log.map(({ id }) => String(id))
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
    { id: "1", role: "user", text: "<sender>字 @file" },
    { id: "2", role: "assistant", text: "working note" },
    { id: "2.1", role: "toolCall", text: 'read {\n  "path": "a"\n}' },
    { id: "3", role: "output", text: "read:\noutput" },
    { id: "6", role: "assistant", text: "Hi\n\nthere" },
  ])
  const all = selection(rows, preview)
  assert.ok(all)
  assert.deepEqual(
    all.map((entry) => [entry.type === "message" && entry.message.role, entry.parentId]),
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
  const subset = selection(rows, [preview[4], preview[0]])
  assert.ok(subset)
  assert.deepEqual(
    subset.map(({ id, parentId }) => [id, parentId]),
    [
      ["1", null],
      ["6", "1"],
    ],
  )
  assert.equal(subset[1].timestamp, new Date(6000).toISOString())
  assert.equal(selection(rows, [{ ...preview[3], text: "stale output" }]), undefined)
  assert.equal(selection(rows, [{ ...preview[2], role: "assistant" }]), undefined)
  assert.equal(selection(rows, [{ ...preview[1], id: "unknown" }]), undefined)
  assert.equal(selection(rows, [preview[0], preview[0]]), undefined)
  assert.equal(selection(rows, []), undefined)
})

test("fails instead of sharing incomplete history if an earlier page cannot be read", async () => {
  await assert.rejects(
    snapshot(async () => ({ items: [], more: true })),
    /invalid transcript page/,
  )
})

test("shares prose, individual calls and results independently, even in a single assistant entry", async () => {
  const calls = ["one", "two"].map((id) => ({
    type: "toolCall",
    id,
    name: "read",
    arguments: { path: `path-${id}` },
  }))
  const items = [
    {
      id: 1,
      kind: "pi.assistant",
      model: [{ role: "assistant", timestamp: 1000, content: [text("intro"), ...calls] }],
    },
    ...calls.map(({ id }, index) => ({
      id: index + 2,
      kind: "pi.tool-result",
      model: [
        {
          role: "toolResult",
          timestamp: 2000,
          toolName: "read",
          toolCallId: id,
          isError: false,
          content: [text(`result-${id}`)],
        },
      ],
    })),
  ]
  const rows = await snapshot(async () => ({ items, more: false }))
  const [prose, first, second, output1, output2] = rows.map((row) => row.preview)
  const mixed = selection(rows, [output2, output1, second])
  assert.ok(mixed)
  assert.equal(mixed.length, 3)
  const [call, standalone, paired] = mixed
  assert.ok(call.type === "message" && call.message.role === "assistant")
  assert.deepEqual(call.message.content, [{ ...calls[1], id: second.id }])
  assert.ok(standalone.type === "custom_message" && standalone.display)
  assert.match(String(standalone.content), /result-one/)
  assert.ok(paired.type === "message" && paired.message.role === "toolResult")
  assert.equal(paired.message.toolCallId, second.id)
  assert.doesNotMatch(JSON.stringify(mixed), /intro|path-one/)
  const together = selection(rows, [second, first, prose])
  assert.ok(
    together?.length === 1 &&
      together[0].type === "message" &&
      together[0].message.role === "assistant",
  )
  assert.deepEqual(together[0].message.content, [
    text("intro"),
    { ...calls[0], id: first.id },
    { ...calls[1], id: second.id },
  ])
  assert.doesNotMatch(JSON.stringify(selection(rows, [prose])), /read|path-|result-/)
  assert.doesNotMatch(JSON.stringify(selection(rows, [first])), /intro|path-two|result-/)
})
