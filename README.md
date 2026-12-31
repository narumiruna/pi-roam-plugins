# Pi Roam plugins

You can install each plugin independently. Select a plugin for setup and usage instructions.

| Plugin                                             | What it does                                                                                                                           | Folder         |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| [3D Model Viewer](packages/model-viewer/README.md) | Rotate, pan, zoom and inspect GLB, glTF, OBJ and STL files beside your conversation.                                                   | `model-viewer` |
| [Auto Title](packages/auto-title/README.md)        | Update session titles as the topic changes, unless you rename them yourself.                                                           | `auto-title`   |
| [Browser](packages/browser/README.md)              | Browse with Pi in temporary Chromium tabs, test responsive layouts and send comments with cropped screenshots.                         | `browser`      |
| [Codex Voice](packages/codex-voice/README.md)      | Press **F8** or click the microphone to dictate into a draft using your OpenAI Codex sign-in.                                          | `codex-voice`  |
| [Fonts](packages/fonts/README.md)                  | Search installed fonts or enter font names for the interface, conversations, code, and terminals.                                      | `fonts`        |
| [GitHub](packages/github/README.md)                | Browse issues, pull requests and Actions, inspect failed jobs and insert reviewed excerpts into a draft.                               | `github`       |
| [Idea Picker](packages/idea-picker/README.md)      | Compare ranked ideas, ask for alternatives and send your choices back to the original conversation after review.                       | `idea-picker`  |
| [Share conversation](packages/share/README.md)     | Preview selected messages, then publish them to Radius or a secret GitHub Gist with Pi CLI’s `/share`. Supports `PI_SHARE_VIEWER_URL`. | `share`        |
| [Side Chat](packages/side-chat/README.md)          | Ask a side question in a temporary pane on the right without interrupting the main conversation.                                       | `side-chat`    |
| [Slides](packages/slides/README.md)                | Play interactive Slidev exports beside your conversation, search for a slide or present in full screen.                                | `slides`       |
| [Soft Layers](packages/soft-layers/README.md)      | Give the Coding sidebar, pane tabs, messages and composer a softer look in both new and existing chats.                                | `soft-layers`  |
| [Usage](packages/usage/README.md)                  | Check Codex limits and reset times, and explore seven days of messages beside your conversation.                                       | `usage`        |

## Install a plugin locally

Use **Node.js 26.15.1 or newer** and run all commands from the repository root.

To install **Share conversation**, run:

```sh
npm ci
pi-roam plugin install ./packages/share
```

For another plugin, replace `share` with its folder name from the table.

## Develop plugins

Keep each plugin’s implementation and styles in `src/` and its tests in `test/`. Chord looks for entry points directly in the folders listed by `chord.plugins` (`packages/*`). Keep `plugin.ts` there and re-export each facet from the package root, as in `packages/share/server.ts`.

Install [prek](https://prek.j178.dev/installation/) to manage the Git hooks and the environments for Biome and zizmor.

If this checkout previously used Husky, run `git config --local --unset core.hooksPath` before `prek install`.

Install dependencies, enable the hooks, and build all plugins:

```sh
npm install
prek install
npm run build
```

### Build and test

Each directory under `packages/` is an npm workspace. Use `-w` to target a single plugin, as shown here for `share`.

| Task                                                                                 | Command                           |
| ------------------------------------------------------------------------------------ | --------------------------------- |
| Test one plugin                                                                      | `npm test -w packages/share`      |
| Build one plugin                                                                     | `npm run build -w packages/share` |
| Run Biome, Pi Roam plugin checks, tests, and TypeScript checks across all workspaces | `npm run ci`                      |
| Run all Git hooks on all files                                                       | `prek run --all-files`            |
| Audit GitHub Actions and Dependabot configuration                                    | `prek run zizmor --all-files`     |

### Before you commit

The hooks in [`prek.toml`](prek.toml) check staged files:

- [Biome](https://github.com/biomejs/pre-commit) formats code, organizes imports, runs lint checks, and applies safe fixes.
- [zizmor](https://github.com/zizmorcore/zizmor-pre-commit) audits supported YAML files with `--pedantic`.

If a hook changes files, review and stage the changes before retrying the commit.

For each releasable change, run `npm run changeset` and commit the generated changeset with your code.

## Releases

The root package is private. Each plugin has its own version.

When changesets reach `main`, the [release workflow](.github/workflows/release.yml) opens or updates a version pull request. Merging it publishes each affected package to npm and creates a Git tag and GitHub release for each one.

### Configure publishing

- **npm:** Configure each package’s trusted publisher to use this GitHub repository and the `release.yml` workflow.
- **GitHub:** To use GitHub’s built-in token, enable **Allow GitHub Actions to create and approve pull requests** in the repository’s Actions settings. Alternatively, set the `PAT_TOKEN` repository secret to a token with write access to repository contents and pull requests.

### Version packages and generate changelogs

`npm run version-packages` applies changesets and updates each plugin’s `plugin.json` to match its npm package version. [Changesets](https://github.com/changesets/changesets/tree/main/packages/changelog-github) links changelog entries to commits, pull requests, and authors.

- **GitHub Actions** sets `GITHUB_REPOSITORY` automatically. The Changesets action passes the selected token to the version script as `GITHUB_TOKEN`.
- **For local runs**, set `GITHUB_REPOSITORY` to `owner/repo` and `GITHUB_TOKEN` to a token with access to that repository before running the command.

## Maintain repository automation

- **Biome:** Keep the hook revision in `prek.toml`, the `@biomejs/biome` version in `package.json`, and the schema version in `biome.json` aligned. After upgrading Biome, run `npm exec -- biome migrate --write`.
- **GitHub Actions:** Workflows pin actions to commits and scope permissions to individual jobs. CI cancels superseded runs. Releases run one at a time per branch without canceling an active release.
- **Dependabot:** New dependency versions must be at least seven days old before Dependabot proposes them. This delay does not apply to security updates.
