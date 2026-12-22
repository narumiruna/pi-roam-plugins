import type { SessionEntry } from "@earendil-works/pi-coding-agent"
import { INPUT_ENTRY, inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness"
import type { EntriesPage, EntriesQuery } from "@earendil-works/pi-roam/v1/sessions"
import type { EntryRecord } from "@earendil-works/pi-roam/v1/web"
import type { Message } from "./own.ts"

type ModelMessage = NonNullable<EntryRecord["model"]>[number]
type Row = { preview: Message; entryId: string; message: ModelMessage }

function textOf(parts: readonly { type: string; text?: string }[]) {
  return parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n\n")
}

// Only the fields represented in the preview belong in a share, not Roam's input context,
// private thinking, provider signatures, tool details or attachments.
function review(entries: EntryRecord[]): Row[] {
  const rows: Row[] = []
  const calls = new Map<string, string>()
  for (const entry of entries) {
    const id = String(entry.id)
    const { kind } = entry
    const source = entry.model?.[0]
    if (!source) continue
    const { role, timestamp } = source
    if (role === "user" && (kind === INPUT_ENTRY || kind === "pi.user")) {
      const { content } = source
      if (
        kind === INPUT_ENTRY &&
        (inputAuthor(entry)?.kind !== "person" || typeof content === "string")
      )
        continue
      const text =
        typeof content === "string"
          ? content
          : textOf(kind === INPUT_ENTRY ? saidParts(content, entry) : content)
      if (text.trim())
        rows.push({
          preview: { id, role, text },
          entryId: id,
          message: { role, content: text, timestamp },
        })
    } else if (role === "assistant" && kind === "pi.assistant") {
      const { api, provider, model, usage, stopReason } = source
      const metadata = { role, timestamp, api, provider, model, usage, stopReason } as const
      const content = source.content
        .filter((block) => block.type === "text")
        .map(({ type, text }) => ({ type, text }))
      const text = textOf(content)
      if (text.trim())
        rows.push({ preview: { id, role, text }, entryId: id, message: { ...metadata, content } })
      for (const [index, block] of source.content.entries()) {
        if (block.type !== "toolCall") continue
        // A single assistant entry may contain prose and several independently selectable calls.
        const key = `${id}.${index}`
        calls.set(block.id, key)
        const call = { type: block.type, id: key, name: block.name, arguments: block.arguments }
        rows.push({
          preview: {
            id: key,
            role: "toolCall",
            text: `${call.name} ${JSON.stringify(call.arguments, null, 2)}`,
          },
          entryId: id,
          message: { ...metadata, content: [call] },
        })
      }
    } else if (role === "toolResult" && kind === "pi.tool-result") {
      const { toolName, isError } = source
      const toolCallId = calls.get(source.toolCallId)
      if (!toolCallId) continue
      calls.delete(source.toolCallId)
      const text = textOf(source.content)
      if (!text) continue
      rows.push({
        preview: { id, role: "output", text: `${toolName}${isError ? " (error)" : ""}:\n${text}` },
        entryId: id,
        message: {
          role,
          toolCallId,
          toolName,
          isError,
          content: [{ type: "text", text }],
          timestamp,
        },
      })
    }
  }
  return rows
}

export async function snapshot(
  entries: (query: EntriesQuery) => Promise<EntriesPage>,
): Promise<Row[]> {
  const records: EntryRecord[] = []
  let maxEntry: EntriesQuery["maxEntry"]
  for (;;) {
    // Descending pages are returned oldest first. Walk backwards so new turns cannot drift into the snapshot.
    const page = await entries({ limit: 100, order: "descending", ...(maxEntry && { maxEntry }) })
    const items = page.items as EntryRecord[]
    records.push(...items.toReversed())
    if (!page.more) return review(records.reverse())
    const oldest = items[0]?.id
    if (!oldest || oldest <= 1 || (maxEntry !== undefined && oldest > maxEntry)) {
      throw new Error("narumiruna.share: invalid transcript page")
    }
    // The upper bound is inclusive; entry IDs are positive integers.
    maxEntry = (oldest - 1) as EntryRecord["id"]
  }
}

// Rebuild from the server transcript in original order. Never accept unreviewed content from
// the page or implicitly attach an output that arrived after the preview.
export function selection(rows: Row[], selected: Message[]): SessionEntry[] | undefined {
  const wanted = new Map(selected.map((item) => [item.id, item]))
  if (!wanted.size || wanted.size !== selected.length) return
  const entries: SessionEntry[] = []
  const calls = new Set<string>()
  for (const { preview, entryId, message } of rows) {
    const item = wanted.get(preview.id)
    if (!item) continue
    if (item.role !== preview.role || item.text !== preview.text) return
    wanted.delete(item.id)
    if (preview.role === "toolCall") calls.add(preview.id)
    const previous = entries.at(-1)
    if (
      message.role === "assistant" &&
      previous?.id === entryId &&
      previous.type === "message" &&
      previous.message.role === "assistant"
    ) {
      previous.message.content.push(...message.content)
      continue
    }
    const base = {
      id: entryId,
      parentId: previous?.id ?? null,
      timestamp: new Date(message.timestamp).toISOString(),
    }
    if (message.role === "toolResult" && !calls.has(message.toolCallId)) {
      // Pi renders native toolResult entries only under a call. A visible custom message keeps
      // standalone output readable without inventing a call or exposing its arguments.
      entries.push({
        ...base,
        type: "custom_message",
        display: true,
        customType: "Output",
        content: preview.text.replace(/\r\n?/g, "\n").replace(/^/gm, "    "),
      })
    } else {
      entries.push({
        ...base,
        type: "message",
        message:
          message.role === "assistant" ? { ...message, content: [...message.content] } : message,
      })
    }
  }
  return wanted.size ? undefined : entries
}
