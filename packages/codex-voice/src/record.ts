import { MAX_BYTES, MAX_SECONDS, RATE } from "./own.ts"

export class RecordingError extends Error {
  readonly reason: "unsupported" | "microphone" | "invalidClip" | "noSpeech"

  constructor(reason: RecordingError["reason"]) {
    super(reason)
    this.reason = reason
  }
}

// Decode the browser's own container (WebM, MP4, …) at the rate expected by Codex.
async function decode(blob: Blob) {
  const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await blob.arrayBuffer())
  if (audio.length < RATE / 2 || audio.length * 2 > MAX_BYTES)
    throw new RecordingError("invalidClip")
  const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i))
  const pcm = new Uint8Array(audio.length * 2)
  const view = new DataView(pcm.buffer)
  for (let i = 0; i < audio.length; i++) {
    let sample = 0
    for (const channel of channels) sample += channel[i]
    sample = Math.max(-1, Math.min(1, sample / channels.length))
    view.setInt16(i * 2, sample * (sample < 0 ? 32768 : 32767), true)
  }
  if (!pcm.some(Boolean)) throw new RecordingError("noSpeech")
  return pcm
}

export async function record(signal: AbortSignal, ready: (stop: () => void) => void) {
  if (
    !navigator.mediaDevices?.getUserMedia ||
    typeof MediaRecorder === "undefined" ||
    typeof OfflineAudioContext === "undefined"
  ) {
    throw new RecordingError("unsupported")
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } })
  let clip: Blob
  try {
    // Permission can be granted after the composer was closed or the recording cancelled.
    signal.throwIfAborted()
    const recorder = new MediaRecorder(stream)
    const chunks: Blob[] = []
    const result = Promise.withResolvers<Blob>()
    let stopping = false
    const stop = () => {
      if (recorder.state !== "recording" || stopping) return
      stopping = true
      recorder.stop()
    }
    const abort = () => result.reject(signal.reason)
    signal.addEventListener("abort", abort, { once: true })
    const limit = setTimeout(
      () => result.reject(new RecordingError("invalidClip")),
      MAX_SECONDS * 1000,
    )
    try {
      recorder.onstart = () => ready(stop)
      recorder.ondataavailable = ({ data }) => chunks.push(data)
      recorder.onerror = () => result.reject(new RecordingError("microphone"))
      recorder.onstop = () => {
        if (!stopping) result.reject(new RecordingError("microphone"))
        else result.resolve(new Blob(chunks, { type: recorder.mimeType }))
      }
      recorder.start()
      clip = await result.promise
    } finally {
      signal.removeEventListener("abort", abort)
      clearTimeout(limit)
      recorder.onstart = recorder.ondataavailable = recorder.onstop = recorder.onerror = null
      if (recorder.state !== "inactive") recorder.stop()
    }
  } finally {
    for (const track of stream.getTracks()) track.stop()
  }
  signal.throwIfAborted()
  return decode(clip)
}
