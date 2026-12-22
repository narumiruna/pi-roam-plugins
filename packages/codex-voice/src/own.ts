import {
  bytes,
  method,
  obj,
  oneOf,
  Server,
  type Static,
  str,
  ThingId,
  union,
  WorkspaceId,
} from "@earendil-works/pi-roam/v1"
import { voicePlugin } from "../plugin.ts"

export const RATE = 24_000
export const MAX_SECONDS = 120
export const MAX_BYTES = RATE * 2 * MAX_SECONDS
export const UPLOAD = voicePlugin.route("clip")
export const Transcript = union([
  obj({ text: str({ min: 1, max: 65536 }) }),
  obj({ error: oneOf("login", "failed", "noSpeech", "denied", "quota", "timeout", "invalidClip") }),
])
export type Transcript = Static<typeof Transcript>

export const Voice = voicePlugin.remote("dictation", {
  version: 1,
  params: { workspace: WorkspaceId, agents: oneOf("own", "new") },
  hostAddress: () => Server(),
  admission: obj({}),
  methods: {
    prepare: method(undefined, ThingId),
    uploadUrl: method(ThingId, str()),
    transcribe: method(obj({ provider: ThingId, pcm: bytes({ max: MAX_BYTES }) }), Transcript),
  },
})
