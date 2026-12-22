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
import { firstMessageName, personText, readTitle, titlePrompt } from "../src/title.ts"

function input(text: string, kind = "person"): EntryRecord {
  return {
    id: ids.entry(1),
    conversationId: ROOT_CONVERSATION_ID,
    kind: INPUT_ENTRY,
    data: { author: { kind }, chat: { messages: 1 }, mentions: [{ blocks: 1 }] },
    model: [
      {
        role: "user",
        content: ["sender", "other people's chat", text, "expanded file"].map(fauxText),
        timestamp: 0,
      },
    ],
  }
}

test("recognizes Pi Roam's first-message name, including whitespace and the 100-unit cut", () => {
  assert.equal(firstMessageName([input("  Fix\n\tmy\u0000 code   ")]), "Fix my code")
  const prefix = "字".repeat(99)
  assert.equal(firstMessageName([input(`${prefix}😄 more`)]), prefix)
  assert.equal(firstMessageName([input("start", "plugin"), input("mine")]), "")
})

test("only a person's typed input can trigger a title", () => {
  for (const kind of ["plugin", "subagent", "conversation", "agent"]) {
    assert.equal(personText(input("not a request", kind)), "")
  }
  assert.equal(personText({ ...input("custom"), kind: "example.widget" }), "")
  assert.equal(personText(undefined), "")
})

test("sends only bounded, quoted public text and the generated title", () => {
  const request = personText(input(`@file ${"a".repeat(1193)}😄more`))
  const reply = fauxAssistantMessage([fauxThinking("private"), fauxText("答".repeat(3000))])
  const prompt = titlePrompt("舊標題", request, reply)
  assert.equal(prompt.messages.length, 1)
  assert.deepEqual(JSON.parse(prompt.messages[0].content), {
    previous: "舊標題",
    request: `@file ${"a".repeat(1193)}`,
    answer: "答".repeat(800),
  })
})

test("normalizes a single title and never takes thinking, tool calls or partial output", () => {
  const reply = fauxAssistantMessage([
    fauxThinking("private"),
    fauxText(" 標題：「製作  Pi 外掛」 "),
  ])
  assert.equal(readTitle(reply), "製作 Pi 外掛")
  assert.equal(readTitle(fauxAssistantMessage('Title: "Search logs"')), "Search logs")
  for (const text of ["  ", "title\nexplanation", "x".repeat(61)]) {
    assert.equal(readTitle(fauxAssistantMessage(text)), undefined)
  }
  assert.equal(readTitle({ ...reply, stopReason: "length" }), undefined)
  assert.equal(readTitle(fauxAssistantMessage([fauxThinking("private")])), undefined)
  assert.equal(
    readTitle(fauxAssistantMessage([fauxText("no"), fauxToolCall("read", {})])),
    undefined,
  )
})
