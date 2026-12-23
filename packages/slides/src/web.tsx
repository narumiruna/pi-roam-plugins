import { defineFacet, Translations } from "@earendil-works/pi-roam/v1"
import { LayersIcon, plugin } from "@earendil-works/pi-roam/v1/web"
import { fileViewer } from "@earendil-works/pi-roam/v1/web/files"
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript"
import { slidesPlugin } from "../plugin.ts"
import { messages } from "./messages.ts"
import { SlidesPane } from "./pane.tsx"
import { Viewer } from "./viewer.tsx"

export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations)
  const title = messages.message("title")
  // Leave the default, script-free HTML and Markdown viewers alone.
  fileViewer(self, {
    viewer: slidesPlugin.id("deck"),
    title,
    extensions: ["slidev"],
    holds: "bytes",
    component: Viewer,
  })
  self.contribute(SessionParts, [
    sidePart({
      token: plugin("narumiruna.slides").sidePart<undefined>("pane"),
      title,
      icon: LayersIcon,
      placement: "beside",
      keepMounted: true,
      component: SlidesPane,
    }),
  ])
})
