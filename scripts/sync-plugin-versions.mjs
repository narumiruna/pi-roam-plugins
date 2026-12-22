import { glob, readFile, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"

// Changesets versions the npm packages; Roam reads its version from the adjacent manifest.
for await (const path of glob("packages/*/plugin.json")) {
  const manifest = JSON.parse(await readFile(path, "utf8"))
  const { version } = JSON.parse(await readFile(join(dirname(path), "package.json"), "utf8"))
  if (manifest.version !== version) {
    manifest.version = version
    await writeFile(path, `${JSON.stringify(manifest, null, 2)}\n`)
  }
}
