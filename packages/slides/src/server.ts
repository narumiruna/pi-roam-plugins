import { contribute, defineFacet } from "@earendil-works/pi-roam/v1"
import { Http } from "@earendil-works/pi-roam/v1/server"
import { slidesPlugin } from "../plugin.ts"
import { player } from "./frame.ts"
import { FRAME } from "./own.ts"

export default defineFacet((host) => {
  contribute(host, slidesPlugin.id("player"), (self) => {
    self.contribute(Http, {
      routes: {
        // Static bootstrap only. Files grants the viewer access to the selected deck separately.
        [`GET ${FRAME}`]: { public: true, handler: async (request) => player(request.framer) },
      },
    })
  })
})
