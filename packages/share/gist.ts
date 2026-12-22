import { execFile } from "node:child_process"

// Keep the conversation off disk, out of the process arguments and out of error messages.
export function createGist(html: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      "gh",
      ["gist", "create", "--public=false", "--filename", "session.html", "-"],
      { env: { ...process.env, GH_HOST: "github.com", GH_PROMPT_DISABLED: "1" }, timeout: 30_000 },
      (error, stdout) => {
        const id = /^https:\/\/gist\.github\.com\/(?:[\w-]+\/)?([a-f0-9]+)$/.exec(
          stdout.trim(),
        )?.[1]
        if (error || !id) reject(new Error("narumiruna.share: no Gist ID"))
        else resolve(id)
      },
    )
    // gh can exit before reading stdin (for example, if not signed in).
    child.stdin?.on("error", reject).end(html)
  })
}
