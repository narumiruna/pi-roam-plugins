import assert from "node:assert/strict"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { createGist } from "../gist.ts"

test("sends session.html through stdin to gh, strictly as an unlisted Gist", async (t) => {
  const bin = await mkdtemp(join(tmpdir(), "share-gh-"))
  const path = process.env.PATH
  t.after(async () => {
    process.env.PATH = path
    await rm(bin, { recursive: true, force: true })
  })
  process.env.PATH = bin
  const gh = join(bin, "gh")
  await writeFile(
    gh,
    `#!/bin/sh
[ "$*" = 'gist create --public=false --filename session.html -' ] || exit 1
[ "$GH_HOST" = github.com ] || exit 1
/bin/cat > "$0.input"
echo https://gist.github.com/example/abcd1234
`,
    { mode: 0o700 },
  )
  const body = "<div>字 $HOME</div>"
  assert.equal(await createGist(body), "abcd1234")
  assert.equal(await readFile(`${gh}.input`, "utf8"), body)
  await writeFile(gh, "#!/bin/sh\n/bin/cat >/dev/null\necho https://other.test/abc\n")
  await assert.rejects(createGist(body))
  await writeFile(gh, "#!/bin/sh\n/bin/cat >/dev/null\necho 'private details' >&2\nexit 1\n")
  await assert.rejects(createGist(body), /no Gist ID/)
})
