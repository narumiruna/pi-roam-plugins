import { type ExecFileException, execFile } from "node:child_process"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { isAbsolute, join } from "node:path"
import { promisify } from "node:util"
import type { Problem } from "./own.ts"
import { validRepo } from "./repo.ts"

const execute = promisify(execFile)

export class CliError extends Error {
  readonly problem: Problem

  constructor(problem: Problem) {
    super(problem)
    this.problem = problem
  }
}

function problem(error: ExecFileException, signal: AbortSignal): Problem {
  if (signal.aborted) return signal.reason?.name === "TimeoutError" ? "timeout" : "failed"
  if (error.code === "ENOENT") return "missing"
  if (error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return "tooLarge"
  if (error.killed) return "timeout"
  const text = error.stderr?.toString("utf8") ?? ""
  if (/rate limit|HTTP 429/i.test(text)) return "rateLimited"
  if (
    error.code === 4 ||
    /gh auth login|HTTP 401|bad credentials|requires authentication/i.test(text)
  )
    return "login"
  if (
    error.code === "EACCES" ||
    /HTTP 403|forbidden|permission denied|resource not accessible/i.test(text)
  )
    return "denied"
  if (/HTTP 404|HTTP 410|not found|expired|log unavailable/i.test(text)) return "unavailable"
  return "failed"
}

// Only github.ts constructs these arguments. Isolate gh from Pi's cwd and remove its cached job logs.
export async function runGh(args: string[], signal: AbortSignal): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "roam-github-"))
  try {
    signal.throwIfAborted()
    const pending = execute("gh", args, {
      cwd: dir,
      env: {
        ...process.env,
        GH_HOST: "github.com",
        GH_REPO: "",
        GH_CACHE_DIR: dir,
        TMPDIR: dir,
        TMP: dir,
        TEMP: dir,
        GH_PROMPT_DISABLED: "1",
        GH_NO_UPDATE_NOTIFIER: "1",
        GH_NO_EXTENSION_UPDATE_NOTIFIER: "1",
        GH_DEBUG: "",
        GH_FORCE_TTY: "",
        GH_PAGER: "",
        NO_COLOR: "1",
        GIT_TERMINAL_PROMPT: "0",
      },
      signal,
      timeout: 20_000,
      killSignal: "SIGKILL",
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
    })
    pending.child.stdin?.end()
    return (await pending).stdout
  } catch (error) {
    // Neither the command, its output nor the raw execFile error may reach a caller or a trace.
    throw new CliError(problem(error as ExecFileException, signal))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

const github =
  /^(?:https:\/\/github\.com(?::443)?\/|git@github\.com:|ssh:\/\/(?:git@)?github\.com(?::22)?\/)(.+)$/i

export async function repositories(folder: string, signal?: AbortSignal): Promise<string[]> {
  if (!isAbsolute(folder) || signal?.aborted) return []
  try {
    // Restrict discovery to this repository's own URLs. A NUL separates records even if a URL contains a newline.
    const { stdout } = await execute(
      "git",
      [
        "-C",
        folder,
        "config",
        "--local",
        "--no-includes",
        "--null",
        "--get-regexp",
        "^remote\\..*\\.url$",
      ],
      {
        env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0" },
        signal,
        timeout: 5_000,
        killSignal: "SIGKILL",
        maxBuffer: 256 * 1024,
        windowsHide: true,
      },
    )
    const repos = new Map<string, string>()
    for (const entry of stdout.split("\0")) {
      const url = entry.slice(entry.indexOf("\n") + 1)
      const repo = github
        .exec(url)?.[1]
        ?.replace(/\/$/, "")
        .replace(/\.git$/i, "")
      if (repo && validRepo(repo) && !repos.has(repo.toLowerCase()))
        repos.set(repo.toLowerCase(), repo)
    }
    return [...repos.values()]
  } catch {
    // No git, worktree or matching remotes: manual repository entry is still available.
    return []
  }
}
