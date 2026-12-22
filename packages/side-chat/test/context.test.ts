import assert from "node:assert/strict"
import { test } from "node:test"
import { INPUT_ENTRY } from "@earendil-works/pi-roam/v1/harness"
import { ids } from "@earendil-works/pi-roam/v1/testing"
import {
  type EntryRecord,
  fauxAssistantMessage,
  fauxText,
  fauxThinking,
  fauxToolCall,
  ROOT_CONVERSATION_ID,
} from "@earendil-works/pi-roam/v1/worker"
import { snapshot } from "../src/context.ts"

const entry = { id: ids.entry(1), conversationId: ROOT_CONVERSATION_ID }
const user = (content: string): EntryRecord => ({
  ...entry,
  kind: "pi.user",
  model: [{ role: "user", content, timestamp: 0 }],
})

test("the snapshot keeps only recent public text, in chronological order", () => {
  const input: EntryRecord = {
    ...entry,
    kind: INPUT_ENTRY,
    data: { author: { kind: "person" }, chat: { messages: 1 }, mentions: [{ blocks: 1 }] },
    model: [
      {
        role: "user",
        timestamp: 0,
        content: ["sender block", "chat digest", "What about @notes?", "attachment contents"].map(
          fauxText,
        ),
      },
    ],
  }
  assert.equal(
    snapshot([
      {
        ...entry,
        kind: "pi.assistant",
        model: [fauxAssistantMessage([fauxThinking("private"), fauxText("Hi!")])],
      },
      {
        ...entry,
        kind: "pi.assistant",
        model: [fauxAssistantMessage([fauxText("step"), fauxToolCall("read", {})])],
      },
      { ...input, data: { author: { kind: "agent" } } },
      input,
      user("Hello"),
      { ...entry, kind: "pi.reset" },
      user("Previous context"),
    ]),
    "user: Hello\n\nuser: What about @notes?\n\nassistant: Hi!",
  )
})

test("the most recent 40,000 characters win", () => {
  const excerpt = snapshot([user("recent"), user("x".repeat(50_000))])
  assert.equal(excerpt.length, 40_000)
  assert.ok(excerpt.endsWith("\n\nuser: recent"))
})
