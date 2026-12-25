import {
  defineFacet,
  invalid,
  nul,
  obj,
  SessionId,
  type Static,
  sessionOf,
  union,
} from "@earendil-works/pi-roam/v1"
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness"
import { thingServer } from "@earendil-works/pi-roam/v1/server"
import { ideaPickerPlugin } from "../plugin.ts"
import { PickerKind } from "./contract.ts"
import { Groups, type Proposals } from "./model.ts"

const Board = obj({ session: SessionId, conversation: ConversationKey, groups: Groups })
const boards = ideaPickerPlugin.thingValue(PickerKind, "boards", {
  version: 1,
  schema: union([Board, nul()]),
  empty: null,
})

function rank(id: string, options: Static<typeof Proposals>, start = 1) {
  const names = options.map((option) => option.name.trim())
  if (new Set(names).size !== options.length)
    throw invalid("args", "Give each option a distinct name.")
  return options
    .toSorted((a, b) => b.score - a.score)
    .map((option, index) => ({ ...option, id: `${id}${start + index}` }))
}

export default defineFacet((host) => {
  thingServer(host, PickerKind, {
    values: [boards],
    making: async ({ thing, workspace, input, by }, ctx) => {
      if (by.kind !== "agent" || by.session !== sessionOf(workspace)) {
        throw invalid("args", "Only the session's own agents can create pickers here.")
      }
      const groups = input.groups.map((group, index) => {
        const id = String.fromCharCode(65 + index)
        return { ...group, id, round: 1, options: rank(id, group.options) }
      })
      await boards.start(
        thing,
        { session: by.session, conversation: input.conversation, groups },
        ctx,
      )
    },
    implement: ({ self, thing }) => {
      const board = boards.at(self, thing)
      const current = self.derive([board.value], ([value]) => {
        if (!value) throw new Error("Idea Picker was not initialized.")
        return value
      })
      return {
        session: () => self.derive([current], ([value]) => value.session),
        conversation: () => self.derive([current], ([value]) => value.conversation),
        groups: () => self.derive([current], ([value]) => value.groups),
        replace: ({ group, round, options }, ctx) =>
          board.update((value) => {
            const target = value?.groups.find((g) => g.id === group)
            if (!target) throw invalid("args", "Unknown group. Read the picker first.")
            if (target.round !== round)
              throw invalid("args", "This group has already changed. Read the picker again.")
            // Options are numbered in display order. Retired IDs never mean a different idea.
            const next = Number(target.options.at(-1)?.id.slice(group.length)) + 1
            target.options = rank(group, options, next)
            target.round++
            return value
          }, ctx),
      }
    },
  })
})
