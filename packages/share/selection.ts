import type { Message } from "./own.ts"

export type Item = {
  message: Message
  number: number
  searchable: string
  sensitive: boolean
}

export type Turn = {
  number: number
  items: Item[]
  dialogue: Item[]
}

export function isTool({ message }: Item) {
  return message.role === "toolCall" || message.role === "output"
}

const names = {
  user: "user 使用者",
  assistant: "pi",
  toolCall: "tool call 工具呼叫",
  output: "output 輸出",
}

// A local review hint, not a guarantee of redaction. Never log matching text.
const credential =
  /\b(?:[a-z0-9_-]{0,64}(?:token|password|secret|api[_-]?key)|authorization)["']?\s*[:=]\s*["']?\S|-----BEGIN [\w ]*PRIVATE KEY-----|(?:^|[\s/\\"'])\.env\b/i

export function indexPreview(messages: Message[]) {
  const turns: Turn[] = []
  const items = messages.map((message, index) => {
    const item = {
      message,
      number: index + 1,
      searchable: `${names[message.role]} ${message.text}`.toLowerCase(),
      sensitive: credential.test(message.text),
    }
    let turn = turns.at(-1)
    if (!turn || message.role === "user") {
      turn = { number: turns.length + 1, items: [], dialogue: [] }
      turns.push(turn)
    }
    turn.items.push(item)
    if (!isTool(item)) turn.dialogue.push(item)
    return item
  })
  return { items, turns }
}

export function search(items: Item[], query: string) {
  const terms = query.toLowerCase().trim().split(/\s+/)
  return items.filter((item) =>
    terms.every((term) =>
      /^#\d+$/.test(term) ? item.number === Number(term.slice(1)) : item.searchable.includes(term),
    ),
  )
}

export function missingQuestions(turns: Turn[], selected: Set<Item>) {
  return turns.flatMap(({ dialogue }) => {
    const question = dialogue[0]
    return question?.message.role === "user" &&
      !selected.has(question) &&
      dialogue.some((item) => selected.has(item))
      ? [question]
      : []
  })
}

export function checked(items: Item[], selected: Set<Item>) {
  let count = 0
  for (const item of items) if (selected.has(item)) count++
  return { count, state: count === 0 ? false : count === items.length ? true : ("mixed" as const) }
}

type History = { past: Set<Item>[]; selected: Set<Item>; future: Set<Item>[] }
export type Change = "add" | "remove" | "replace"
type Action = "undo" | "redo" | { kind: Change; items: Item[] }

export function initial(items: Item[]): History {
  return { past: [], selected: new Set(items.filter((item) => !isTool(item))), future: [] }
}

export function change(history: History, action: Action): History {
  const { past, selected, future } = history
  if (action === "undo") {
    const last = past.at(-1)
    return last
      ? { past: past.slice(0, -1), selected: last, future: [...future, selected] }
      : history
  }
  if (action === "redo") {
    const next = future.at(-1)
    return next
      ? { past: [...past, selected], selected: next, future: future.slice(0, -1) }
      : history
  }
  const next = action.kind === "replace" ? new Set<Item>() : new Set(selected)
  for (const item of action.items) {
    if (action.kind === "remove") next.delete(item)
    else next.add(item)
  }
  if (next.size === selected.size && [...next].every((item) => selected.has(item))) return history
  return { past: [...past.slice(-49), selected], selected: next, future: [] }
}
