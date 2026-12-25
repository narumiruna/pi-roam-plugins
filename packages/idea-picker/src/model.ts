import {
  arr,
  bool,
  int,
  type MessagesOf,
  obj,
  oneOf,
  type Static,
  str,
  type Translator,
} from "@earendil-works/pi-roam/v1"

import type { messages } from "./messages.ts"

const label = str({ min: 1, max: 80, pattern: "\\S" })
const description = str({ min: 1, max: 400, pattern: "\\S" })
const option = {
  name: label,
  score: int({ min: 0, max: 100 }),
  benefit: description,
  tradeoff: description,
}
const question = { name: label, question: description, mode: oneOf("single", "multiple") }
const id = str({ min: 1, max: 16 })
const round = int({ min: 1 })
const maxGroups = 12
const maxOptions = 12

export const Proposals = arr(obj(option), { min: 2, max: maxOptions })
export const Questions = arr(obj({ ...question, options: Proposals }), { min: 1, max: maxGroups })
export const Groups = arr(obj({ ...question, id, round, options: arr(obj({ ...option, id })) }))
export type Group = Static<typeof Groups>[number]
export type Option = Group["options"][number]

export const Decisions = arr(
  obj({
    group: id,
    round,
    selected: arr(id, { max: maxOptions }),
    regenerate: bool(),
    feedback: str({ max: 500 }),
  }),
  { max: maxGroups },
)
export type Decisions = Static<typeof Decisions>
export type Decision = Decisions[number]

export function decisionFor(group: Group, drafts: Decisions): Decision {
  return (
    drafts.find((d) => d.group === group.id && d.round === group.round) ?? {
      group: group.id,
      round: group.round,
      selected: [],
      regenerate: false,
      feedback: "",
    }
  )
}

export function toggle(group: Group, draft: Decision, id: string): Decision {
  const selected = draft.selected.includes(id)
    ? draft.selected.filter((value) => value !== id)
    : group.mode === "single"
      ? [id]
      : [...draft.selected, id]
  return { ...draft, selected, regenerate: false, feedback: "" }
}

export function replyText(
  thing: string,
  groups: Group[],
  drafts: Decisions,
  t: Translator<typeof messages.namespace, MessagesOf<typeof messages>>,
): string {
  let regenerate = false
  const lines = groups.map((group) => {
    const draft = decisionFor(group, drafts)
    const title = `${group.id} ${JSON.stringify(group.name)} (${t("round", group.round)})`
    if (draft.regenerate) {
      regenerate = true
      const feedback = draft.feedback.trim()
      return `${title}: ${t("replace")}${feedback ? ` — ${JSON.stringify(feedback)}` : ""}`
    }
    const selected = group.options
      .filter((o) => draft.selected.includes(o.id))
      .map((o) => `${o.id} ${JSON.stringify(o.name)}`)
    return `${title}: ${selected.length ? `${t("selected")} ${selected.join(", ")}` : t("undecided")}`
  })
  return [
    `Idea Picker · ${thing}`,
    ...lines,
    t("preferences"),
    ...(regenerate ? [t("replaceRequest")] : []),
  ].join("\n")
}
