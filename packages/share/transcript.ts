import { INPUT_ENTRY, inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness"
import type { EntriesPage, EntriesQuery } from "@earendil-works/pi-roam/v1/sessions"
import type { EntryRecord } from "@earendil-works/pi-roam/v1/web"
import type { Message } from "./own.ts"

// Use the same positional decoding as Roam's transcript. Never serialize the raw model context.
function visibleMessage(entry: EntryRecord): Message | undefined {
  const message = entry.model?.[0]
  let content: string | readonly { type: string; text?: string }[]
  if (entry.kind === "pi.assistant" && message?.role === "assistant") {
    if (message.content.some((part) => part.type === "toolCall")) return
    content = message.content
  } else if (message?.role === "user" && (entry.kind === INPUT_ENTRY || entry.kind === "pi.user")) {
    content = message.content
    if (entry.kind === INPUT_ENTRY) {
      if (inputAuthor(entry)?.kind !== "person" || typeof content === "string") return
      content = saidParts(content, entry)
    }
  } else {
    return
  }
  const text =
    typeof content === "string"
      ? content
      : content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n\n")
  if (text.trim()) return { id: entry.id, role: message.role, text }
}

export async function snapshot(
  entries: (query: EntriesQuery) => Promise<EntriesPage>,
): Promise<Message[]> {
  const messages: Message[] = []
  let maxEntry: EntriesQuery["maxEntry"]
  for (;;) {
    // Descending pages are returned oldest first. Walk backwards so new turns cannot drift into the snapshot.
    const page = await entries({ limit: 100, order: "descending", ...(maxEntry && { maxEntry }) })
    const items = page.items as EntryRecord[]
    for (const item of items.toReversed()) {
      const message = visibleMessage(item)
      if (message) messages.push(message)
    }
    if (!page.more) return messages.reverse()
    const oldest = items[0]?.id
    if (!oldest || oldest <= 1 || (maxEntry !== undefined && oldest > maxEntry)) {
      throw new Error("narumiruna.share: invalid transcript page")
    }
    // The upper bound is inclusive; entry IDs are positive integers.
    maxEntry = (oldest - 1) as EntryRecord["id"]
  }
}
