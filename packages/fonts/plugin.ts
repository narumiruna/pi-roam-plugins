import { obj, plugin, str } from "@earendil-works/pi-roam/v1"

export const fontsPlugin = plugin("narumiruna.fonts")

export const MAX_LENGTH = 256
const families = str({ max: MAX_LENGTH })

export const Fonts = fontsPlugin.preference("families", {
  version: 1,
  schema: obj({ ui: families, prose: families, code: families }),
  default: { ui: "", prose: "", code: "" },
})
