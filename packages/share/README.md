# Share conversation

Share a read-only snapshot of the current Pi Roam conversation through a secret GitHub Gist. Recipients open the link in the pi.dev session viewer without signing in to your Pi.

## Setup

Install [GitHub CLI](https://cli.github.com/) on the **Pi Roam server**, not the session's remote machine. As the user running the server, sign in with `gh auth login -h github.com -s gist`. The `gh` executable must be on the server's PATH.

From the repository root, run `npm ci` and `pi-roam plugin install ./packages/share`. Choose **Apply** if prompted.

## Share a snapshot

1. As a Pi owner, open a session and press **Ctrl+K** (**Cmd+K** on macOS). Choose **Share conversation…**.
2. Review the main conversation and uncheck any messages you want to omit. **Refresh preview** includes newer messages and resets your selection.
3. Choose **Create secret Gist**, then **Copy link**. Opening the preview alone never publishes anything.

Only selected user text and Pi replies are included. Tool calls, tool output, thinking, expanded mentions, attachments, chat between people and subagent transcripts are not exported. Check the text itself for secrets. The exported HTML is limited to 2 MiB.

A secret Gist is **unlisted, not private**. Anyone with the link can read it, and the Gist identifies the server's GitHub account. Later messages aren't synced. Use **View Gist** to delete it on GitHub; this doesn't remove copies people have saved.
