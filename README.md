# Pi Roam plugins

Each directory in `packages/` is an npm workspace and a standalone Pi Roam plugin. Use Node.js 26.15.1 or newer.

- [BTW](packages/btw/README.md) — ask side questions in a temporary right-hand pane without interrupting the main conversation.
- [Fonts](packages/fonts/README.md) — search installed fonts or enter names to customize the interface, conversations, code, and terminals.
- [Share conversation](packages/share/README.md) — preview selected messages and use Pi CLI’s `/share` to publish via Radius or a secret GitHub Gist, with `PI_SHARE_VIEWER_URL` support.

To use a plugin locally, run these commands from the repository root, replacing `share` with the plugin’s folder name:

```sh
npm ci
pi-roam plugin install ./packages/share
```

To work on just that plugin, run `npm test -w packages/share` or `npm run build -w packages/share`.

## Human workflow

Install [prek](https://prek.j178.dev/installation/), then install dependencies and enable the Git hooks. prek manages the Biome and zizmor hook environments:

```sh
npm install
prek install
npm run build
```

For an existing Husky checkout, run `git config --local --unset core.hooksPath` before `prek install`.

## Automation

```sh
npm run ci
```

The CI command runs Biome, Pi Roam plugin checks, tests, and TypeScript across the workspaces.

[`prek.toml`](prek.toml) uses the official [Biome hooks](https://github.com/biomejs/pre-commit) to format, organize imports, lint, and apply safe fixes to staged files before each commit. It also uses the official [zizmor hook](https://github.com/zizmorcore/zizmor-pre-commit) with `--pedantic` to audit supported staged YAML files. If a hook changes files, review and stage the changes before retrying the commit.

Run all hooks manually:

```sh
prek run --all-files
```

Keep the Biome hook revision aligned with `@biomejs/biome` in `package.json` and the schema version in `biome.json`. When updating Biome, migrate its configuration with `npm exec -- biome migrate --write`.

GitHub Actions use commit-pinned actions and job-scoped permissions. CI cancels superseded runs. Dependabot waits at least seven days before proposing new dependency versions; security updates are not delayed.

Audit the GitHub Actions and Dependabot configuration:

```sh
prek run zizmor --all-files
```

## Release workflow

The root is private. Each plugin is versioned independently. `npm run version-packages` applies Changesets and synchronizes `plugin.json` with the npm package version.

Create and commit a changeset with each releasable change:

```sh
npm run changeset
```

When changesets reach `main`, [`.github/workflows/release.yml`](.github/workflows/release.yml) opens or updates a version pull request. Merging that pull request publishes the package, creates its Git tag, and creates a GitHub release.

To let Changesets open version pull requests with GitHub’s built-in token, enable **Allow GitHub Actions to create and approve pull requests** in the repository’s Actions settings. Alternatively, set the `PAT_TOKEN` secret to a token with write access to repository contents and pull requests.

Release runs are serialized per branch and do not cancel an active release.

Publishing uses npm trusted publishing. Configure the npm package's trusted publisher with this GitHub repository and the `release.yml` workflow.

### GitHub changelog

[Changesets](https://github.com/changesets/changesets/tree/main/packages/changelog-github) links changelog entries to commits, pull requests, and authors during versioning.
GitHub Actions supplies `GITHUB_REPOSITORY` automatically. The Changesets action passes the selected token to the version script as `GITHUB_TOKEN`.

To run `npm run version-packages` locally, set `GITHUB_REPOSITORY` to `owner/repo` and provide `GITHUB_TOKEN` with access to that repository.
