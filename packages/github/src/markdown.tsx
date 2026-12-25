import { githubTags } from "@earendil-works/elanor-markdown/core"
import {
  imageLinks,
  Markdown,
  type MarkdownComponents,
  type MarkdownContentProps,
  type MarkdownImageProps,
  type MarkdownListItemProps,
  markdownComponents,
} from "@earendil-works/elanor-markdown/react"
import { Heading, List } from "@earendil-works/elanor-react"
import { useMessages } from "@earendil-works/pi-roam/v1/web"
import { Children, createContext, isValidElement, useContext, useId } from "react"
import styles from "./detail.module.css"
import { messages } from "./messages.ts"

const alerts = [
  ["[!NOTE]", "alertNote"],
  ["[!TIP]", "alertTip"],
  ["[!IMPORTANT]", "alertImportant"],
  ["[!WARNING]", "alertWarning"],
  ["[!CAUTION]", "alertCaution"],
] as const

// Match the first line of a parsed quote, never markers inside code or later paragraphs.
function Quote({ children }: MarkdownContentProps) {
  const { t } = useMessages(messages)
  const [first, ...blocks] = Children.toArray(children)
  if (isValidElement<MarkdownContentProps>(first) && first.type === markdownComponents.paragraph) {
    const [marker, next, ...rest] = Children.toArray(first.props.children)
    const label = alerts.find(([tag]) => tag === marker)?.[1]
    if (
      label &&
      (next === undefined || (isValidElement(next) && next.type === markdownComponents.break))
    ) {
      return (
        <blockquote className={styles.alert} data-alert={label}>
          <strong>{t(label)}</strong>
          {rest.length > 0 && <markdownComponents.paragraph>{rest}</markdownComponents.paragraph>}
          {blocks}
        </blockquote>
      )
    }
  }
  return <markdownComponents.blockquote>{children}</markdownComponents.blockquote>
}

// Elanor normally lets the reader toggle tasks. This pane only reads GitHub state.
function ListItem({ task, children }: MarkdownListItemProps) {
  const id = useId()
  if (!task)
    return <markdownComponents.listItem task={null}>{children}</markdownComponents.listItem>
  return (
    <List.Item id={id} dir="auto" className={styles.task}>
      {children}
      <input type="checkbox" checked={task.checked} disabled aria-labelledby={id} />
    </List.Item>
  )
}

// Omit decorative summary icons without losing the only label of an image-only link.
const InSummary = createContext(false)

function ImageLink(props: MarkdownImageProps) {
  if (useContext(InSummary) && !props.alt) return null
  return <imageLinks.image {...props} />
}

const components: Partial<MarkdownComponents> = {
  ...imageLinks,
  image: ImageLink,
  details: ({ summary, ...props }) => (
    <markdownComponents.details
      {...props}
      summary={summary === null ? null : <InSummary value>{summary}</InSummary>}
    />
  ),
  blockquote: Quote,
  listItem: ListItem,
  heading: ({ depth, children }) => (
    <Heading level={depth === 1 ? 4 : depth === 2 ? 5 : 6} size={depth === 1 ? 5 : 6} dir="auto">
      {children}
    </Heading>
  ),
}

export function GitHubMarkdown({ text }: { text: string }) {
  return (
    <div className={styles.markdown}>
      <Markdown text={text} allowedTags={githubTags} components={components} breaks />
    </div>
  )
}
