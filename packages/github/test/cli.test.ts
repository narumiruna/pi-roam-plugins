import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type TestContext, test } from "node:test"
import { CliError, repositories, runGh } from "../src/cli.ts"

async function sandbox(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "roam-cli-test-"))
  const env = process.env
  process.env = { HOME: dir, PATH: dir, GH_HOST: "other.example", GH_REPO: "else/where" }
  t.after(async () => {
    process.env = env
    await rm(dir, { recursive: true, force: true })
  })
  return {
    dir,
    path: env.PATH,
    gh: (body: string) =>
      writeFile(join(dir, "gh"), `#!${process.execPath}\n${body}`, { mode: 0o700 }),
  }
}

const signal = new AbortController().signal

test("Git reads only local GitHub.com fetch URLs and canonicalizes SSH, HTTPS and duplicates", async (t) => {
  const { dir, path } = await sandbox(t)
  assert.deepEqual(await repositories(dir, signal), []) // No git on PATH.
  process.env.PATH = path
  const folder = join(dir, "working folder")
  const nested = join(folder, "subfolder")
  await mkdir(nested, { recursive: true })
  assert.deepEqual(await repositories(folder, signal), [])
  execFileSync("git", ["init", "--quiet", folder])
  assert.deepEqual(await repositories(folder, signal), [])
  const config = join(folder, ".git/config")
  const remote = (url: string, i: number) => `[remote "example${i}"]\n  url = "${url}"\n`
  await writeFile(config, remote("git@github.com:Example/One.git", 0))
  assert.deepEqual(await repositories(nested, signal), ["Example/One"])
  await writeFile(join(folder, ".git/included"), remote("https://github.com/other/included", 42))
  await writeFile(
    config,
    [
      "[include]\n  path = included\n",
      ...[
        "git@github.com:Example/One.git",
        "https://github.com/example/ONE/",
        "https://GitHub.com/Example/two.git/",
        "ssh://git@github.com:22/Example/three.git",
        "ssh://git@github.com/Example/four",
        "git@gitlab.com:wrong/host",
        "https://github.com.example/other/host",
        "https://token@github.com/other/credentials",
        "https://github.com/other/repo/extra",
        "https://github.com/other/query?token=private",
        "https://example.com/other/repo\\nhttps://github.com/other/injected",
        "git@github.com:--option/repo",
      ].map(remote),
    ].join(""),
  )
  process.env.GIT_DIR = join(dir, "not-this-repo")
  assert.deepEqual(await repositories(nested, signal), [
    "Example/One",
    "Example/two",
    "Example/three",
    "Example/four",
  ])
  assert.deepEqual(await repositories(".", signal), [])
  assert.deepEqual(await repositories(folder, AbortSignal.abort()), [])
})

test("gh gets literal arguments, noninteractive GitHub.com settings and a disposable cache", async (t) => {
  const { gh } = await sandbox(t)
  await gh(`
    const { GH_HOST, GH_REPO, GH_PROMPT_DISABLED, GH_CACHE_DIR } = process.env
    require('node:fs').writeFileSync(GH_CACHE_DIR + '/logs', 'private')
    console.log(JSON.stringify({ args: process.argv.slice(2), GH_HOST, GH_REPO, GH_PROMPT_DISABLED, GH_CACHE_DIR }))
  `)
  const args = ["api", "graphql", "-f", "query=query { viewer { login } }"]
  const output = JSON.parse(await runGh(args, signal))
  assert.deepEqual(output, {
    args,
    GH_HOST: "github.com",
    GH_REPO: "",
    GH_PROMPT_DISABLED: "1",
    GH_CACHE_DIR: output.GH_CACHE_DIR,
  })
  await assert.rejects(stat(output.GH_CACHE_DIR), { code: "ENOENT" })
})

test("gh failures expose a problem, not the command, private output or diagnostics", async (t) => {
  const { gh } = await sandbox(t)
  const args = ["api", "repos/private/project"]
  await assert.rejects(runGh(args, signal), { problem: "missing" })
  for (const [problem, stderr] of [
    ["login", "To get started, run gh auth login"],
    ["login", "HTTP 401"],
    ["denied", "Resource not accessible by integration (HTTP 403)"],
    ["rateLimited", "API rate limit exceeded (HTTP 403)"],
    ["unavailable", "log not found"],
    ["failed", "unrecognized diagnostic"],
  ]) {
    await gh(
      `console.log('private data'); console.error('private token ${stderr}'); process.exitCode = 1`,
    )
    await assert.rejects(runGh(args, signal), (error) => {
      assert.ok(error instanceof CliError)
      assert.equal(error.problem, problem)
      assert.doesNotMatch(JSON.stringify(error) + error.stack, /private/)
      return true
    })
  }
})

test("oversized, timed out and cancelled reads stop without a partial response", async (t) => {
  const { gh } = await sandbox(t)
  const args = ["run", "view", "123", "--log"]
  await gh(`process.stdout.write(Buffer.alloc(9 * 1024 * 1024))`)
  await assert.rejects(runGh(args, signal), { problem: "tooLarge" })
  await gh(`setInterval(() => {}, 1000)`)
  await assert.rejects(runGh(args, AbortSignal.timeout(50)), { problem: "timeout" })
  await assert.rejects(runGh(args, AbortSignal.abort()), { problem: "failed" })
})
