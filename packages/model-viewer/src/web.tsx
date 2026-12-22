import { defineFacet, Translations } from "@earendil-works/pi-roam/v1"
import { fileViewer } from "@earendil-works/pi-roam/v1/web/files"
import { modelViewerPlugin } from "../plugin.ts"
import { messages } from "./messages.ts"
import { ModelViewer } from "./viewer.tsx"

export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations)
  const viewer = { title: messages.message("title"), component: ModelViewer }
  fileViewer(self, {
    ...viewer,
    viewer: modelViewerPlugin.id("model"),
    extensions: ["glb", "stl"],
    holds: "bytes",
  })
  fileViewer(self, {
    ...viewer,
    viewer: modelViewerPlugin.id("text-model"),
    extensions: ["gltf", "obj"],
    holds: "text",
  })
})
