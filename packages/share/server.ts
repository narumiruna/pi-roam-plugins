import { defineFacet, forbidden, invalid, withTicks } from "@earendil-works/pi-roam/v1"
import { admitOwner } from "@earendil-works/pi-roam/v1/server"
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions"
import { createGist } from "./gist.ts"
import { renderSnapshot } from "./html.ts"
import { messages } from "./messages.ts"
import { Share } from "./own.ts"
import { snapshot } from "./transcript.ts"

export default defineFacet((host) => {
  host.serve(
    Share,
    ({ session, conversation }) => ({
      preview: async (ctx) => {
        const feed = withTicks(await ctx.get(AgentConversation, { session, conversation }), "read")
        if (!feed) throw forbidden("narumiruna.share: transcript not readable")
        return snapshot((query) => feed.entries(query, ctx))
      },
      publish: async (selected) => {
        const html = renderSnapshot(selected)
        if (Buffer.byteLength(html) > 2 * 1024 * 1024) {
          throw invalid("args", "narumiruna.share: snapshot too large", {
            message: messages.message("tooLarge"),
          })
        }
        try {
          return await createGist(html)
        } catch {
          throw invalid("args", "narumiruna.share: gist creation failed", {
            message: messages.message("failed"),
          })
        }
      },
    }),
    { admit: admitOwner, untraced: true },
  )
})
