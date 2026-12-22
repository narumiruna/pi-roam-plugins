import { Marked } from "@earendil-works/pi-roam/v1/server"
import type { Message } from "./own.ts"

function escapeHtml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
}

// A read-only document: keep code and Markdown formatting but never load or follow user-supplied URLs.
const markdown = new Marked({
  renderer: {
    html: ({ text }) => escapeHtml(text),
    image: ({ raw }) => escapeHtml(raw),
    link: ({ raw }) => escapeHtml(raw),
    text(token) {
      return "tokens" in token && token.tokens
        ? this.parser.parseInline(token.tokens)
        : escapeHtml(token.text)
    },
  },
})

export function renderSnapshot(messages: readonly Message[]): string {
  const body = messages
    .map(({ role, text }) => {
      const user = role === "user"
      const content = user ? escapeHtml(text) : markdown.parse(text, { async: false })
      return `<article><header>${user ? "User" : "Pi"}</header><div class="${role}" dir="auto">${content}</div></article>`
    })
    .join("\n")

  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pi Roam conversation</title>
<style>
:root { color-scheme: light dark; font: 16px/1.6 system-ui, sans-serif; }
body { max-width: 46rem; margin: auto; padding: 2rem 5%; overflow-wrap: anywhere; }
h1 { font-size: 1.2rem; }
article { margin-block: 2rem; }
header { font-size: .85rem; font-weight: 650; margin-bottom: .5rem; opacity: .75; }
.user, pre { background: light-dark(#f1f4f8, #242831); padding: 1rem; border-radius: .75rem; }
.user { white-space: pre-wrap; }
.assistant > :first-child { margin-top: 0; }
pre, table { display: block; overflow-x: auto; }
code { font-size: .9em; }
blockquote { margin-inline: 0; padding-inline: 1rem; border-left: .2rem solid #8996ab; }
table { border-collapse: collapse; }
th, td { border: 1px solid #8996ab; padding: .35rem .7rem; }
</style>
</head><body><h1>Pi Roam conversation</h1>
${body}
</body></html>`
}
