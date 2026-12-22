# Share conversation

Open **Share conversation…** from the Pi Roam Command Palette (**Ctrl+K** or **Cmd+K**). This owner-only command publishes a snapshot using Pi CLI’s `/share`. It does not invite anyone into your live Pi Roam session.

## Setup

From the repository root, run `npm ci` and `pi-roam plugin install ./packages/share`. Choose **Apply** if prompted. The plugin includes a pinned `@earendil-works/pi-coding-agent`; it does not run a separately installed `pi` executable.

Sharing uses the **Pi Roam server’s** environment, credentials and global Pi settings, not the session worker’s. Configure `sessionShareDestination` in `~/.pi/agent/settings.json` (or your `PI_CODING_AGENT_DIR`):

- `auto` (default): use Radius when authenticated, otherwise GitHub. A failed Radius upload does **not** retry on GitHub.
- `radius`: share the session JSONL with your Radius organization. Sign in via `/login radius` in Pi CLI on the server.
- `gist`: share Pi’s HTML export via a secret GitHub Gist. Install [GitHub CLI](https://cli.github.com/) on the server’s PATH and run `gh auth login -h github.com -s gist` as the server user.

### Custom Gist viewer

Set `PI_SHARE_VIEWER_URL` in the environment that starts the **Pi Roam server**, then restart the server with that environment. Setting the variable in a session terminal won’t change an already running server. For example:

```sh
export PI_SHARE_VIEWER_URL="https://viewer.example.com/session/"
```

Pi CLI appends `#<gist-id>` to that exact HTTP(S) URL. The default is `https://pi.dev/session/`. Use a trusted Pi-compatible viewer: it can read the Gist. This setting does not change where the snapshot is stored. Radius returns its own URL; to always use your viewer, set `"sessionShareDestination": "gist"`.

## Choose what to share

The pane opens in **Selected** view with **User** and **Pi** checked. **Tool call** (name and arguments) and **Output** (text results) start unchecked. Each tag shows its selected count. Clicking a partially selected tag selects the rest of that type; clicking a full tag clears it. Other types stay unchanged. For example, choose **Deselect all** then **Pi** to share only replies.

- **All** and **Selected** change the view, not the selection. Use the turn checkboxes or **Pick turns** to select questions and replies without adding tools. Expand **Tool data** to inspect individual calls and results.
- Press `/` in the pane to search by text, type, tool name or row number (e.g. `#12`). Multiple terms must all match. Press **Esc** to clear. The three match actions add, remove or keep only matching rows. The type tags, **Select all** and **Deselect all** always apply to the whole conversation.
- Use **Ctrl/Cmd+Z** to undo a selection change and **Ctrl/Cmd+Shift+Z** to redo it outside the search field. **Reset** restores the default selection. **Refresh preview** loads newer messages and starts over.

## Review and publish

Choose **Preview** at the top to review every selected row, even those hidden by a search. Remove any unwanted rows or restore missing questions. Nothing is uploaded until you choose **Share selected**. Then choose **Copy link**.

- Check for secrets and private file contents. Local warnings flag some common credential patterns and `.env` paths; they do not redact text or catch every secret.
- The plugin builds a single Pi session branch, preserving timestamps, model information and usage. Output selected without its call appears as an **Output** message without the call arguments. Check the result itself for any arguments echoed by the tool.
- Roam system prompts, tool schemas, thinking, attachments, expanded mentions, chat digests and other conversations are omitted. The snapshot is not synced. Selected entry data and Gist HTML are each limited to 2 MiB.
- Secret Gists are **unlisted, not private**. Anyone with the link can read them and see the GitHub account. Use **View Gist** to delete a Gist on GitHub; this cannot revoke saved copies.

## Maintenance

`src/native.ts` calls Pi CLI’s `shareSession` in an isolated Node process. Its internal module paths and terminal status format are not public SDK APIs. When updating the pinned dependency, run `npm test -w packages/share` to check both destinations with synthetic data and mocked uploads.
