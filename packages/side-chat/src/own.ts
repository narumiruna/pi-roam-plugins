import {
  arr,
  method,
  nul,
  obj,
  Session,
  SessionId,
  type Static,
  str,
  union,
} from "@earendil-works/pi-roam/v1"
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness"
import { sideChatPlugin } from "../plugin.ts"

export const QUESTION_LIMIT = 16_000
const Turn = obj({ id: str(), question: str(), answer: str() })
export type Turn = Static<typeof Turn>

export const SideChat = sideChatPlugin.remote("thread", {
  version: 1,
  params: { session: SessionId, conversation: ConversationKey, pane: str({ min: 1, max: 64 }) },
  hostAddress: ({ session }) => Session({ session }),
  admission: obj({}),
  state: { turns: arr(Turn), current: union([Turn, nul()]) },
  methods: { ask: method(str({ min: 1, max: QUESTION_LIMIT })) },
  ticks: { send: { gives: ["turns", "current", "ask"] } },
})
