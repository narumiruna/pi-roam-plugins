import {
  editor,
  type IdOf,
  int,
  method,
  nul,
  obj,
  SessionId,
  str,
  viewer,
} from "@earendil-works/pi-roam/v1"
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness"
import { ideaPickerPlugin } from "../plugin.ts"
import { messages } from "./messages.ts"
import { Groups, Proposals, Questions } from "./model.ts"

export const PickerView = ideaPickerPlugin.view("picker")
export const Replacement = {
  group: str({ min: 1, max: 1 }),
  round: int({ min: 1 }),
  options: Proposals,
}
export const PickerKind = ideaPickerPlugin.thing("picker", {
  version: 1,
  make: { atLeast: editor, for: "agents" },
  input: obj({ conversation: ConversationKey, groups: Questions }),
  state: { session: SessionId, conversation: ConversationKey, groups: Groups },
  methods: { replace: method(obj(Replacement), nul()) },
  ticks: {
    read: {
      label: messages.message("read"),
      gives: ["session", "conversation", "groups"],
      atLeast: viewer,
    },
    write: {
      label: messages.message("write"),
      gives: ["read", "replace"],
      atLeast: editor,
      for: "agents",
    },
  },
})
export const PickerId = str<IdOf<typeof PickerKind>>()
