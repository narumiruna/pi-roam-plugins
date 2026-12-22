# Codex Voice

Dictate into the Pi Roam composer with a browser microphone and your OpenAI Codex subscription. The plugin inserts text at the caret; it never sends a message. It works in new and existing sessions, independently of the chat model.

## Setup

1. From the repository root, run `npm ci` and `pi-roam plugin install ./packages/codex-voice`. Choose **Apply** if prompted.
2. As a Pi owner, open **Settings → New → Model provider → OpenAI Codex** and sign in with your subscription, unless you already have one in scope. Choose **OpenAI Codex**, not **OpenAI**, and leave its provider configuration at the defaults. No separate API key or FFmpeg installation is needed.
3. Open Roam over HTTPS or localhost in a browser with microphone access, MediaRecorder and Web Audio support. The microphone is on the device running the browser, not the server or session machine.

## Dictate

- Press **F8**, click the microphone beside Send, or choose **Codex Voice** in the command menu. Allow microphone access and wait for the timer before speaking.
- Press **F8** again, press **Enter** in the composer, or click the red stop icon to transcribe. Review the text before sending it.
- Press **Esc** or click **×** to cancel. Cancelling before stopping discards the recording without uploading. Cancelling later prevents insertion but cannot recall an upload.

Record for at least half a second and stop before two minutes. A silent, failed or overlong recording leaves the draft unchanged.

## Account and privacy

Only Pi owners can dictate. The plugin uses the nearest built-in OpenAI Codex provider that the workspace's agents can use. You must manage it. If several are equally near, leave just one enabled. The plugin does not read the Codex CLI's credentials.

After you stop, the browser sends the audio to your Pi Roam server, which sends a mono WAV to ChatGPT's internal transcription endpoint. Access is not guaranteed and may consume quota. The plugin keeps recordings in memory, keeps the Codex token on the server, and sends no draft, conversation or files to ChatGPT. The resulting text is part of your normal Roam draft.

Inspired by [pi-codex-voice](https://github.com/narumiruna/pi-extensions/tree/main/packages/pi-codex-voice). This plugin inserts the original transcription without a second text-model request.
