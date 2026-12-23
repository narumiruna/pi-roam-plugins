# Usage

See your OpenAI Codex subscription limits, reset times and seven days of messages beside a Pi Roam conversation. Inspired by [@narumitw/pi-usage](https://github.com/narumiruna/pi-extensions/tree/main/packages/pi-usage).

## Quick start

1. From the repository root, run `npm ci` and `pi-roam plugin install ./packages/usage`. Choose **Apply** if prompted.
2. As a Pi owner, sign in to **OpenAI Codex** (not OpenAI) under **Settings → New → Model provider**. Use the default provider settings. If you already have a Codex subscription in scope, use that sign-in.
3. In a session, choose **+ → Usage** or press **Ctrl+K** (**Cmd+K** on macOS) and search for **Usage**.

## Read the pane

- Switch between **Remaining** and **Used**. The five-hour and weekly limits overlap; don't add them together. Only reported limits appear. Choose **Reset countdown** to see local reset times instead. Refresh to check the new allowance after a reset.
- Select a bar to inspect the message count for a UTC day. These are account-wide Codex turns, not tokens or messages in just this conversation. The seven days include today. A dash means no data; the total only includes reported days.
- The message report requires a supported personal plan. If it's unavailable, you can still check current limits. **Refresh usage** requests both reports again. Switching views or selecting a day makes no request.

## Account and privacy

Only Pi owners can open reports. Usage selects the nearest built-in Codex sign-in that this session's agents can use, even when the chat uses another model. You must be able to manage and configure it. If several are equally near, enable just one at that level.

Opening the pane or refreshing it asks the Pi server to read ChatGPT's undocumented usage, account-plan and (when supported) daily activity endpoints. These can change or become unavailable. Credentials stay on the server. The plugin doesn't read CLI credentials, send conversation content, store history on disk, redeem resets or make background polling requests.
