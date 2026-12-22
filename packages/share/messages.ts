import { sharePlugin } from "./plugin.ts"

export const messages = sharePlugin.messages({
  en: {
    command: "Share conversation…",
    search: "Share conversation GitHub Gist",
    title: "Share conversation",
    review:
      "Select messages to include. Publishing uses this server’s GitHub account. Anyone with the link can read the secret Gist.",
    loading: "Preparing preview…",
    empty: "No messages to share yet.",
    user: "User",
    assistant: "Pi",
    refresh: "Refresh preview",
    publish: "Create secret Gist",
    done: "Snapshot published. Delete the Gist on GitHub to revoke access.",
    copy: "Copy link",
    gist: "View Gist",
    failed:
      "Could not confirm publication. Check your Gists before retrying. On the Pi Roam server, install gh and run gh auth login -h github.com -s gist.",
    tooLarge: "The snapshot exceeds 2 MiB. Select fewer messages.",
  },
  "zh-Hant": {
    command: "分享對話…",
    search: "Share conversation GitHub Gist",
    title: "分享對話",
    review:
      "請勾選要分享的訊息。發布時會使用伺服器上的 GitHub 帳號。Secret Gist 不公開列出，但任何取得連結的人都能閱讀。",
    loading: "正在準備預覽…",
    empty: "目前沒有可分享的訊息。",
    user: "使用者",
    assistant: "Pi",
    refresh: "重新載入預覽",
    publish: "建立 Secret Gist",
    done: "已發布對話快照。如要撤銷存取權，請到 GitHub 刪除這份 Gist。",
    copy: "複製連結",
    gist: "查看 Gist",
    failed:
      "無法確認是否已發布。重試前請先檢查你的 Gist，並確認 Pi Roam 伺服器已安裝 gh 且執行過 gh auth login -h github.com -s gist。",
    tooLarge: "快照超過 2 MiB，請減少勾選的訊息。",
  },
})
