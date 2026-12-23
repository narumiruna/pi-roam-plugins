# Slides

Play an interactive [Slidev](https://sli.dev/) presentation beside your Pi Roam conversation without running a development server.

## Quick start

From the plugin repository root, run `npm ci` and `pi-roam plugin install ./packages/slides`. Choose **Apply** if prompted.

1. In a Slidev project, run `npx slidev export --format html --output talk.html`.
2. In the project's Roam session, choose **+ → Slides** and select `talk.html`. The first slide appears beside the conversation.
3. Use the arrow buttons to step through the presentation. Click inside the slide to use Slidev's keyboard shortcuts: **←** and **→** for steps, **G** to find a slide by title or number, **O** for the overview and **F** for full screen.

When Slidev exposes speaker notes, they appear below the slide as plain text. Click **Speaker notes** to collapse them. Full screen shows just the presentation.

## Open directly from chat

For a clickable file in chat or **Files**, copy or rename the standalone HTML export to `talk.slidev`. The `.slidev` extension is a convention of this viewer, not a new export format. Ordinary `.html` files still open in Roam's script-free Page viewer. Re-export and reopen the file after editing the slides.

## Supported files

Use a trusted, self-contained Slidev export (tested with Slidev 53.5.1), up to 64 MiB. The viewer reads only the file you select through Pi Roam Files. Its scripts run in a sandbox with temporary storage, without access to the surrounding page. Use embedded fonts and assets: network resources, popups and external links are not supported. Markdown sources and `slidev build` sites are not standalone exports.
