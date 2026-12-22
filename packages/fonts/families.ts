export const roles = ["ui", "prose", "code"] as const
export type Role = (typeof roles)[number]

export const fallback = {
  ui: "var(--primitive-font-family-sans-serif, sans-serif)",
  prose: "var(--primitive-font-family-serif, serif)",
  code: "var(--primitive-font-family-mono, monospace)",
}

// Only generic families are CSS keywords. Everything else is a literal name, never CSS.
const generic =
  /^(?:serif|sans-serif|monospace|system-ui|ui-serif|ui-sans-serif|ui-monospace|ui-rounded|cursive|fantasy|math|emoji|fangsong)$/i

export function fontStack(role: Role, value: string): string | undefined {
  const names = value
    .split(",")
    .map((part) =>
      part
        .trim()
        .replace(/^(["'])(.*)\1$/, "$2")
        .trim(),
    )
    .filter(Boolean)
    .map((name) => (generic.test(name) ? name : JSON.stringify(name)))
  if (names.length === 0) return undefined
  return [...names, fallback[role]].join(", ")
}
