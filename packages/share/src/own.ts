import {
  arr,
  method,
  obj,
  oneOf,
  opt,
  Server,
  SessionId,
  type Static,
  str,
} from "@earendil-works/pi-roam/v1"
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness"
import { sharePlugin } from "../plugin.ts"

export const roles = ["user", "assistant", "toolCall", "output"] as const
const Message = obj({ id: str({ min: 1 }), role: oneOf(...roles), text: str({ min: 1 }) })
export type Message = Static<typeof Message>

const Publication = obj({ url: str(), gist: opt(str()) })
export type Publication = Static<typeof Publication>

export const Share = sharePlugin.remote("snapshot", {
  version: 3,
  params: { session: SessionId, conversation: ConversationKey },
  hostAddress: () => Server(),
  admission: obj({}),
  methods: {
    preview: method(undefined, arr(Message)),
    publish: method(arr(Message, { min: 1 }), Publication),
  },
})
