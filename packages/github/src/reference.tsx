import { AddIcon, useMessages } from "@earendil-works/pi-roam/v1/web"
import type { ComposerButtonProps, SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript"
import { useLayoutEffect, useRef, useState } from "react"
import { detailUrl } from "./detail.tsx"
import styles from "./github.module.css"
import { messages } from "./messages.ts"
import type { Detail } from "./own.ts"

// One registry per page facet. A hidden or second composer must not steal another conversation's text.
export function draftTargets() {
  const targets = new Set<ComposerButtonProps>()
  function Target(props: ComposerButtonProps) {
    useLayoutEffect(() => {
      if (!props.where.session || !props.where.conversation) return
      targets.add(props)
      return () => {
        targets.delete(props)
      }
    }, [props])
    return null
  }
  function insert(
    { session, conversation }: Pick<SidePartProps<undefined>, "session" | "conversation">,
    text: string,
  ) {
    const matches = [...targets].filter(
      ({ where }) => where.session === session && where.conversation === conversation,
    )
    if (matches.length !== 1) return false
    matches[0].insert(text)
    matches[0].focus()
    return true
  }
  return { Target, insert }
}

export function Reference({
  repo,
  detail,
  excerpt,
  insert,
}: {
  repo: string
  detail: Detail
  excerpt: string
  insert: (text: string) => boolean
}) {
  const { t } = useMessages(messages)
  const [text, setText] = useState<string>()
  const [feedback, setFeedback] = useState<"inserted" | "copyManually">()
  const field = useRef<HTMLTextAreaElement>(null)
  const preview = () => {
    const url = detailUrl(repo, detail)
    const summary = `${repo} · ${t(detail.kind)} #${detail.number} · ${detail.title}\n${url}`
    const body = excerpt || detail.body || ""
    setFeedback(undefined)
    setText(
      `${summary}\n${body.slice(0, 3000).toWellFormed()}${body.length > 3000 ? "…" : ""}`.trimEnd(),
    )
  }
  useLayoutEffect(() => {
    if (feedback === "copyManually") field.current?.select()
    else if (text !== undefined && document.activeElement !== field.current) field.current?.focus()
  }, [text, feedback])
  return (
    <div className={styles.reference}>
      {text === undefined ? (
        <button type="button" onClick={preview}>
          <AddIcon />
          {t("quote")}
        </button>
      ) : (
        <>
          <p>{t("notice")}</p>
          <textarea
            ref={field}
            aria-label={t("edit")}
            rows={6}
            value={text}
            onChange={(e) => {
              setFeedback(undefined)
              setText(e.target.value)
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape" && !e.nativeEvent.isComposing) {
                e.stopPropagation()
                setText(undefined)
                setFeedback(undefined)
              }
            }}
          />
          <div className={styles.actions}>
            <button
              type="button"
              disabled={!text.trim()}
              onClick={() => {
                if (insert(text)) {
                  setText(undefined)
                  setFeedback("inserted")
                } else {
                  field.current?.select()
                  setFeedback("copyManually")
                }
              }}
            >
              {t("paste")}
            </button>
            <button
              type="button"
              onClick={() => {
                setText(undefined)
                setFeedback(undefined)
              }}
            >
              {t("cancel")}
            </button>
          </div>
        </>
      )}
      {feedback && <p role="status">{t(feedback)}</p>}
    </div>
  )
}
