import { agentTool, defineFacet, type ThingId, Translations } from "@earendil-works/pi-roam/v1"
import { HowToVoteIcon, thingPage, useMessages } from "@earendil-works/pi-roam/v1/web"
import { type ItemCall, ThingItem, toolCard } from "@earendil-works/pi-roam/v1/web/transcript"
import { PickerKind, PickerView } from "./contract.ts"
import { messages } from "./messages.ts"
import { PICKER_READ, Picker } from "./picker.tsx"

export default defineFacet((_host, self) => {
  const title = messages.message("title")
  thingPage(self, PickerKind, {
    title,
    icon: HowToVoteIcon,
    views: [
      {
        id: PickerView,
        title,
        area: "main",
        component: Picker,
        read: PICKER_READ,
        keepMounted: true,
      },
    ],
  })
  toolCard(self, agentTool(PickerKind.name, "present"), {
    describe: () => ({ kind: "tool", verb: messages.message("presented") }),
    standalone: true,
    item: PickerItem,
  })
  self.contribute(Translations, messages.translations)
})

function PickerItem({ call }: { call: ItemCall }) {
  const { t } = useMessages(messages)
  let picker = call.subject?.picker
  if (!picker && call.output) {
    try {
      picker = JSON.parse(call.output)?.picker
    } catch {
      return null
    }
  }
  if (typeof picker !== "string") return null
  return (
    <ThingItem
      session={call.session}
      thing={picker as ThingId}
      said={t("title")}
      unseen={t("presented")}
    />
  )
}
