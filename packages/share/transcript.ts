import type { SessionMessageEntry } from "@earendil-works/pi-coding-agent"
import { INPUT_ENTRY, inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness"
import type { EntriesPage, EntriesQuery } from "@earendil-works/pi-roam/v1/sessions"
import type { EntryRecord } from "@earendil-works/pi-roam/v1/web"
import type { Message } from "./own.ts"

type ModelMessage = NonNullable<EntryRecord["model"]>[number]
type RecordToShare = { id: number; message: ModelMessage }
type Row = { preview: Message; records: RecordToShare[] }

function textOf(parts: readonly { type: string; text?: string }[]) {
  return parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n\n")
}

// Build the preview and native messages together. Never copy the full model context, signatures,
// tool details, or Roam's sender, chat and mention expansions into the session.
function review(entries: EntryRecord[]): Row[] {
  const rows: Row[] = []
  const calls = new Map<string, Row>()
  for (const entry of entries) {
    const { id, kind } = entry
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
          records: [{ id, message: { role, content: text, timestamp } }],
        })
    } else if (role === "assistant" && kind === "pi.assistant") {
      const { api, provider, model, usage, stopReason } = source
      const content = source.content
        .filter((block) => block.type === "text" || block.type === "toolCall")
        .map((block) =>
          block.type === "text"
            ? { type: block.type, text: block.text }
            : { type: block.type, id: block.id, name: block.name, arguments: block.arguments },
        )
      const tools = content.filter((block) => block.type === "toolCall")
      const text = content
        .map((block) =>
          block.type === "text"
            ? block.text
            : `${block.name} ${JSON.stringify(block.arguments, null, 2)}`,
        )
        .join("\n\n")
      if (!text.trim()) continue
      const row: Row = {
        preview: { id, role: tools.length ? "tools" : role, text },
        records: [
          { id, message: { role, content, timestamp, api, provider, model, usage, stopReason } },
        ],
      }
      rows.push(row)
      for (const tool of tools) calls.set(tool.id, row)
    } else if (role === "toolResult" && kind === "pi.tool-result") {
      const { toolCallId, toolName, isError } = source
      const row = calls.get(toolCallId)
      if (!row) continue
      calls.delete(toolCallId)
      const text = textOf(source.content)
      if (!text) continue
      row.preview.text += `\n\n${toolName}${isError ? " (error)" : ""}:\n${text}`
      const content = [{ type: "text" as const, text }]
      row.records.push({ id, message: { role, toolCallId, toolName, isError, content, timestamp } })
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

// A tool result may arrive between preview and publish. Require a fresh review if the group changed.
export function selection(rows: Row[], selected: Message[]): SessionMessageEntry[] | undefined {
  const wanted = new Map(selected.map((item) => [item.id, item]))
  const records: RecordToShare[] = []
  for (const { preview, records: group } of rows) {
    const item = wanted.get(preview.id)
    if (!item) continue
    if (item.role !== preview.role || item.text !== preview.text) return
    wanted.delete(item.id)
    records.push(...group)
  }
  if (wanted.size || !records.length) return
  records.sort((a, b) => a.id - b.id)
  return records.map(({ id, message }, index) => ({
    type: "message",
    id: String(id),
    parentId: index === 0 ? null : String(records[index - 1].id),
    timestamp: new Date(message.timestamp).toISOString(),
    message,
  }))
}
