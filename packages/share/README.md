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

## Review and publish

Review the selected messages, then choose **Share selected** and **Copy link**. Opening the preview never publishes anything. **Refresh preview** includes newer messages and resets your selection.

- The plugin converts selected user text and Pi replies into a single Pi session branch, preserving timestamps, model information and usage. Tool calls, their arguments and text output are grouped and **unchecked by default**. Review them for credentials and private file contents.
- Roam system prompts, tool schemas, thinking, attachments, expanded mentions, chat digests and other conversations are omitted. The snapshot is not synced. Selected entry data and Gist HTML are each limited to 2 MiB.
- Secret Gists are **unlisted, not private**. Anyone with the link can read them and see the GitHub account. Use **View Gist** to delete a Gist on GitHub; this cannot revoke saved copies.

## Maintenance

`native.ts` calls Pi CLI’s `shareSession` in an isolated Node process. Its internal module paths and terminal status format are not public SDK APIs. When updating the pinned dependency, run `npm test -w packages/share` to check both destinations with synthetic data and mocked uploads.
