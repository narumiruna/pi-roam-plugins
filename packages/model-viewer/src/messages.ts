import { modelViewerPlugin } from "../plugin.ts"

export const messages = modelViewerPlugin.messages({
  en: {
    title: "3D model",
    controls: "Drag to rotate · Scroll or pinch to zoom · Right-drag to pan",
    reset: "Reset view",
    wireframe: "Wireframe",
    unavailable: "Couldn’t read the model. Reopen the file to try again.",
    invalid: "Can’t preview this model. Check the file or export it as an uncompressed GLB.",
    external:
      "This model references other files. Export it as a GLB with embedded buffers and textures.",
    webgl: "Can’t display the model. Check that WebGL 2 is enabled in your browser.",
    large: "This model exceeds the 64 MiB preview limit.",
  },
  "zh-Hant": {
    title: "3D 模型",
    controls: "拖曳旋轉 · 滾輪或雙指縮放 · 右鍵拖曳平移",
    reset: "重設視角",
    wireframe: "線框",
    unavailable: "無法讀取模型。請重新開啟檔案再試一次。",
    invalid: "無法預覽模型。請檢查檔案，或匯出為未壓縮的 GLB。",
    external: "此模型引用了其他檔案。請將資料和貼圖一起嵌入 GLB 再開啟。",
    webgl: "無法顯示模型。請確認瀏覽器已啟用 WebGL 2。",
    large: "此模型超過 64 MiB 的預覽上限。",
  },
})
