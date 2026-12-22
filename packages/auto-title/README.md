# Auto Title

Auto Title uses the conversation’s model to give a Pi Roam session a short title in your language and update it when the topic changes.

## Quick start

From the repository root, run `npm ci` and `pi-roam plugin install ./packages/auto-title`. Choose **Apply** if prompted.

1. Start a session and send a message. After Pi replies, look for the new title in the session list.
2. Continue the conversation. Auto Title asks the model to keep the current title unless the topic changes or the goal becomes clearer.
3. To keep a title of your own, choose **Rename session**. Auto Title only replaces Pi Roam’s first-message title or the last title it set.

The plugin runs in the background after a successful main-conversation reply to a person. It makes up to one additional model request per eligible reply, which may incur charges. It sends the previous generated title, up to 1,200 characters of your request and up to 800 characters of the final reply. It excludes sender information, chat digests, expanded mentions, attachments, tool calls and thinking. It does not post messages or run tools.

If the model is unavailable or returns an unusable title, the session keeps its current name. Installing the plugin does not rename inactive sessions.
