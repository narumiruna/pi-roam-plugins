import type { RequestAuth } from "@earendil-works/pi-roam/v1/providers"
import { MAX_BYTES, RATE, type Transcript } from "./own.ts"

const BACKEND = "https://chatgpt.com/backend-api"
const MAX_RESPONSE = 64 * 1024

// Only used to route a request authenticated by Roam's Codex provider, not to verify a login.
function accountId(token: string): string | undefined {
  const match = /^[\w-]+\.([\w-]+)\.[\w-]+$/.exec(token)
  if (!match) return
  try {
    const claims = JSON.parse(Buffer.from(match[1], "base64url").toString())
    const id = claims?.["https://api.openai.com/auth"]?.chatgpt_account_id
    if (typeof id === "string" && /^[\w-]{1,256}$/.test(id)) return id
  } catch {
    return undefined
  }
}

function wav(pcm: Uint8Array) {
  // PCM, signed 16-bit little-endian, one channel.
  const header = Buffer.alloc(44)
  header.write("RIFF")
  header.writeUInt32LE(36 + pcm.length, 4)
  header.write("WAVEfmt ", 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(RATE, 24)
  header.writeUInt32LE(RATE * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write("data", 36)
  header.writeUInt32LE(pcm.length, 40)
  return new Blob([header, Buffer.from(pcm)], { type: "audio/wav" })
}

async function readTranscript(response: Response): Promise<Transcript> {
  if (!response.ok || !response.body) {
    void response.body?.cancel().catch(() => {})
    switch (response.status) {
      case 401:
        return { error: "login" }
      case 403:
        return { error: "denied" }
      case 429:
        return { error: "quota" }
      default:
        return { error: "failed" }
    }
  }
  const data = Buffer.alloc(MAX_RESPONSE)
  let size = 0
  for await (const chunk of response.body) {
    if (size + chunk.length > MAX_RESPONSE) return { error: "failed" }
    data.set(chunk, size)
    size += chunk.length
  }
  const result = JSON.parse(data.toString("utf8", 0, size))
  if (typeof result?.text !== "string") return { error: "failed" }
  const text = result.text.trim()
  if (!text) return { error: "noSpeech" }
  if (/\p{Cc}/u.test(text.replace(/[\r\n\t]/g, ""))) return { error: "failed" }
  return { text }
}

export async function transcribe(
  pcm: Uint8Array,
  { apiKey, baseUrl }: RequestAuth["auth"],
  signal: AbortSignal,
): Promise<Transcript> {
  if (pcm.length < RATE || pcm.length > MAX_BYTES || pcm.length % 2) return { error: "invalidClip" }
  if (!pcm.some(Boolean)) return { error: "noSpeech" }
  if (
    baseUrl !== undefined &&
    ![BACKEND, `${BACKEND}/`, `${BACKEND}/codex`, `${BACKEND}/codex/`].includes(baseUrl)
  )
    return { error: "login" }
  const account = apiKey && accountId(apiKey)
  if (!account) return { error: "login" }
  try {
    signal.throwIfAborted()
    const body = new FormData()
    body.append("file", wav(pcm), "audio.wav")
    const response = await fetch(`${BACKEND}/transcribe`, {
      method: "POST",
      body,
      signal,
      redirect: "error",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "ChatGPT-Account-ID": account,
        "User-Agent": "pi-roam-codex-voice",
      },
    })
    return await readTranscript(response)
  } catch {
    return { error: signal.aborted ? "timeout" : "failed" }
  }
}
