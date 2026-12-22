import {
  arr,
  int,
  method,
  obj,
  oneOf,
  Server,
  SessionId,
  type Static,
  str,
} from "@earendil-works/pi-roam/v1"
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness"
import { sharePlugin } from "./plugin.ts"

const Message = obj({ id: int(), role: oneOf("user", "assistant"), text: str({ min: 1 }) })
export type Message = Static<typeof Message>

export const Share = sharePlugin.remote("snapshot", {
  version: 1,
  params: { session: SessionId, conversation: ConversationKey },
  hostAddress: () => Server(),
  admission: obj({}),
  methods: {
    preview: method(undefined, arr(Message)),
    publish: method(arr(Message, { min: 1 }), str()),
  },
})
