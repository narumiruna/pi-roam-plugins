import { btwPlugin } from "./plugin.ts"

export const messages = btwPlugin.messages({
  en: {
    title: "BTW",
    command: "BTW: Ask a side question",
    intro:
      "Ask about this conversation without interrupting Pi. Your first question includes a snapshot of recent messages. Closing this pane clears the thread.",
    placeholder: "Ask a side question…",
    followUp: "Ask a follow-up…",
    footer: "Same model as chat · No tools",
    send: "Send to BTW",
    stop: "Stop BTW",
    waiting: "Answering…",
    you: "You",
    loading: "Opening BTW…",
    noModel: "Choose an available model in the conversation, then try again.",
    tooLong: "Shorten your question to 16,000 characters or fewer.",
    failed: "BTW couldn’t finish the answer. Try again.",
  },
  "zh-Hant": {
    title: "BTW",
    command: "BTW：順便問一下",
    intro: "在這裡提問不會打斷 Pi。第一次提問會附上最近的對話快照。關閉此窗格就會清除這串問答。",
    placeholder: "順便問一下…",
    followUp: "繼續追問…",
    footer: "與主對話使用相同模型 · 不使用工具",
    send: "送出到 BTW",
    stop: "停止 BTW 回覆",
    waiting: "正在回答…",
    you: "你",
    loading: "正在開啟 BTW…",
    noModel: "請先在對話中選擇可用的模型，再試一次。",
    tooLong: "請將問題縮短至 16,000 個字元以內。",
    failed: "BTW 無法完成回覆，請再試一次。",
  },
})
