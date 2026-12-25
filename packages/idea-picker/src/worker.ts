import {
  defineFacet,
  forbidden,
  type JsonObject,
  obj,
  sessionOf,
  str,
} from "@earendil-works/pi-roam/v1"
import { conversationKey } from "@earendil-works/pi-roam/v1/harness"
import { chord } from "@earendil-works/pi-roam/v1/worker"
import {
  answered,
  defineTool,
  getThingWith,
  MAKER_NOTE,
  makeAsAgents,
  Shows,
  thingTools,
} from "@earendil-works/pi-roam/v1/worker/harness"
import { PickerId, PickerKind, Replacement } from "./contract.ts"
import { Groups, Questions } from "./model.ts"

export default defineFacet((_host, self) => {
  thingTools(self, PickerKind, {
    description:
      "Idea Picker: open ranked idea cards beside chat for a person to choose, one or many per question.",
    instructions:
      "Use present for a new decision. Write distinct alternatives in the person's language. Score within each group out of 100; put the preferred alternative first on ties. Do not repeat the cards in chat. The picker does not block. Only a confirmed reply reaches you; preferences are not permission to implement. On Regenerate, read the picker, then replace only each requested group, using its feedback and avoiding rejected ideas.",
    tools: ({ here }) => [
      defineTool({
        name: "present",
        description: `Create and open an Idea Picker here. Give each question a short tab name. Use single for alternatives or multiple for compatible ideas. Highest score is recommended, nothing preselected. ${MAKER_NOTE}`,
        parameters: obj({ name: str({ min: 1, max: 200 }), groups: Questions }),
        structuredOutputSchema: obj({ picker: PickerId }),
        // A settled code-mode call retains only its subject for the transcript's Open card.
        subject: (_args, outcome): JsonObject => {
          const output = outcome?.structuredOutput
          if (
            output &&
            typeof output === "object" &&
            !Array.isArray(output) &&
            typeof output.picker === "string"
          ) {
            return { picker: output.picker }
          }
          return {}
        },
        execute: async ({ name, groups }, api, context) =>
          answered(
            await chord(async (ctx) => {
              const input = { groups, conversation: conversationKey(api.conversationId) }
              const picker = await makeAsAgents(here, undefined, PickerKind, { name, input }, ctx)
              await (await ctx.get(Shows, {})).show({ thing: picker }, ctx)
              return { picker }
            }, context),
          ),
      }),
      defineTool({
        name: "read",
        description:
          "Read ranked groups, rounds and stable option IDs from a picker returned by present. No private drafts.",
        parameters: obj({ picker: PickerId }),
        structuredOutputSchema: obj({ groups: Groups }),
        replay: "safe",
        execute: async ({ picker }, _api, context) =>
          answered(
            await chord(async (ctx) => {
              const ref = await getThingWith(PickerKind, picker, "read", ctx)
              return { groups: ref.groups.value }
            }, context),
          ),
      }),
      defineTool({
        name: "replace",
        description:
          "On request, give one group (e.g. B) new options and reopen this picker. Use the current round from read or the confirmed reply. Other groups remain unchanged.",
        parameters: obj({ picker: PickerId, ...Replacement }),
        structuredOutputSchema: obj({}),
        execute: async ({ picker, ...replacement }, api, context) => {
          await chord(async (ctx) => {
            const ref = await getThingWith(PickerKind, picker, "write", ctx)
            if (
              ref.session.value !== sessionOf(here.info.value.workspace) ||
              ref.conversation.value !== conversationKey(api.conversationId)
            ) {
              throw forbidden("Replace groups only in the conversation that created this picker.")
            }
            await ref.replace(replacement, ctx)
            await (await ctx.get(Shows, {})).show({ thing: picker }, ctx)
          }, context)
          return answered({})
        },
      }),
    ],
  })
})
