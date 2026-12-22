import assert from "node:assert/strict"
import { test } from "node:test"
import { renderSnapshot } from "../html.ts"

test("formats Pi's Markdown and code without active HTML or external resources", () => {
  const html = renderSnapshot([
    { id: 1, role: "user", text: "</div><script>alert(1)</script> & 字" },
    {
      id: 2,
      role: "assistant",
      text: [
        "**Answer**",
        "<img src=x onerror=alert(1)>",
        "<script>evil()</script>",
        "[link](javascript:test) ![tracking](https://example.org/image)",
        "```html\n<div>Example</div>\n```",
      ].join("\n\n"),
    },
  ])
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; 字/)
  assert.match(html, /<strong>Answer<\/strong>/)
  assert.match(html, /&lt;div&gt;Example&lt;\/div&gt;/)
  assert.doesNotMatch(html, /<(?:script|img|a|iframe)\b/i)
  assert.match(html, /default-src 'none'/)
})
