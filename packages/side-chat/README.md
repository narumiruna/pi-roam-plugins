# Side Chat

Ask side questions in a pane to the right of the Pi Roam conversation. Pi can keep working in the main pane. Inspired by [@narumitw/pi-btw](https://www.npmjs.com/package/@narumitw/pi-btw).

## Quick start

From the repository root, run `npm ci` and `pi-roam plugin install ./packages/side-chat`. Choose **Apply** if prompted.

1. Open a session with a model selected and permission to send messages.
2. Choose **+ → Side Chat** beside the conversation, or press **Ctrl+K** (**Cmd+K** on macOS) and search for **Side Chat**.
3. Type a question in the Side Chat pane and press **Enter**. Use **Shift+Enter** for a new line. Follow up in the same pane, or close it and reopen to start fresh.

Side Chat sends your question and a text snapshot to the conversation’s model provider. The snapshot uses up to 40,000 characters of user messages and Pi replies from the latest 100 entries. It excludes tools, thinking, attachments and expanded mentions. Follow-ups use the same snapshot and completed side answers, not later main messages. Model usage may incur charges.

Side Chat has no tools and never posts to the main conversation. The thread is temporary: closing the pane, reloading the page or restarting the worker discards it. Open Side Chat from the menu, not with a slash command in the main composer.
