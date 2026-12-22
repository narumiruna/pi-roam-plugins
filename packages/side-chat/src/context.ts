import { INPUT_ENTRY, inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness"
import type { EntryRecord } from "@earendil-works/pi-roam/v1/worker"

// Durable returns newest first. Keep only what people typed and Pi answered, never
// sender blocks, expanded mentions, chat digests, tool traffic or hidden reasoning.
export function snapshot(entries: readonly EntryRecord[]): string {
  const lines: string[] = []
  let remaining = 40_000
  for (const entry of entries) {
    if (entry.kind === "pi.reset" || remaining <= 0) break
    const message = entry.model?.[0]
    let content: string | readonly { type: string; text?: string }[]
    if (entry.kind === INPUT_ENTRY && message?.role === "user") {
      if (inputAuthor(entry)?.kind !== "person" || typeof message.content === "string") continue
      content = saidParts(message.content, entry)
    } else if (entry.kind === "pi.user" && message?.role === "user") {
      content = message.content
    } else if (entry.kind === "pi.assistant" && message?.role === "assistant") {
      if (message.content.some((part) => part.type === "toolCall")) continue
      content = message.content
    } else continue

    const text =
      typeof content === "string"
        ? content
        : content
            .filter((part) => part.type === "text")
            .map((part) => part.text)
            .join("\n")
    if (!text.trim()) continue
    const line = `${message.role}: ${text}`.slice(-remaining)
    lines.push(line)
    remaining -= line.length + 2
  }
  return lines.reverse().join("\n\n")
}
