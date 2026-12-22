import { sharePlugin } from "./plugin.ts"

export const messages = sharePlugin.messages({
  en: {
    command: "Share conversation…",
    search: "Share conversation /share Radius GitHub Gist",
    title: "Share conversation",
    review:
      "Pi CLI shares selected messages, timestamps and model usage with your Radius organization or via a secret Gist anyone with the link can read. Check for secrets before including tool calls and output.",
    loading: "Preparing preview…",
    empty: "No messages to share yet.",
    user: "User",
    assistant: "Pi",
    tools: "Tool calls and output",
    showTools: "Review tool data",
    refresh: "Refresh preview",
    publish: "Share selected",
    doneGist: "Snapshot published. Delete the Gist on GitHub to revoke access.",
    doneRadius: "Snapshot shared with your Radius organization.",
    copy: "Copy link",
    gist: "View Gist",
    failed:
      "Could not confirm publication. Check Radius or GitHub before retrying. Verify Pi CLI settings, sign-in and PI_SHARE_VIEWER_URL on the server.",
    changed: "Messages changed. Refresh the preview before sharing.",
    tooLarge: "The snapshot exceeds 2 MiB. Select fewer messages.",
  },
  "zh-Hant": {
    command: "分享對話…",
    search: "Share conversation /share Radius GitHub Gist",
    title: "分享對話",
    review:
      "Pi CLI 會將勾選的訊息、時間和模型用量分享至 Radius 組織，或建立任何取得連結的人都能閱讀的 Secret Gist。勾選工具呼叫和輸出前，請先檢查有無敏感資訊。",
    loading: "正在準備預覽…",
    empty: "目前沒有可分享的訊息。",
    user: "使用者",
    assistant: "Pi",
    tools: "工具呼叫和輸出",
    showTools: "檢查工具資料",
    refresh: "重新載入預覽",
    publish: "分享已選訊息",
    doneGist: "已發布對話快照。如要撤銷存取權，請到 GitHub 刪除這份 Gist。",
    doneRadius: "已將對話快照分享至你的 Radius 組織。",
    copy: "複製連結",
    gist: "查看 Gist",
    failed:
      "無法確認是否已發布。重試前請先檢查 Radius 或 GitHub，並確認伺服器上的 Pi CLI 設定、登入狀態及 PI_SHARE_VIEWER_URL。",
    changed: "訊息已變更，請重新載入預覽再分享。",
    tooLarge: "快照超過 2 MiB，請減少勾選的訊息。",
  },
})
