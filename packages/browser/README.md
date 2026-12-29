# Browser

Use a real Chromium page beside your Pi Roam conversation. You and Pi can click, type and scroll on the same page. For example, ask Pi to open your local app, then point out a button you want changed.

## Quick start

1. From the repository root, run `npm ci` and `pi-roam plugin install ./packages/browser`. Choose **Apply** if prompted.
2. Open a session with a working folder on **This device**. Choose **+ → Browser** or search for **Open Browser** in the command menu.
3. If prompted, have the Pi owner choose **Install Chromium**. This downloads the browser for the plugin's pinned Playwright version on the Pi server. Linux hosts need Chromium's system libraries and sandbox support.
4. Enter an HTTP(S) URL, or try asking Pi: “Open `http://localhost:3000`, try the mobile layout and check for console errors.” `localhost` is the machine running Pi Roam.

## Reopen a page

- **History** (clock icon) lists the 200 most recent distinct pages shown in the active tab while the pane is visible. It skips visits while Pi is paused and removes URL query strings and fragments. Revisiting a path moves it to the top. Uncheck **Save history on this device** to stop recording new visits. Remove a single entry with ×, or choose **Clear history** and confirm.
- **Favorites:** Select ☆ beside the address to save the current page, or ★ to remove it. Unlike history, a favorite keeps the complete URL, including queries and fragments. Avoid saving links with private tokens. Choose **Favorites** to see up to 200 saved pages.
- Search either list by title or URL, then select a result to open it in a **new shared tab**, even after closing the last tab.

Both lists keep titles and addresses in the browser you use for Pi Roam, per person on this device, across conversations. They are not sent to Pi or other participants. Opening a result shares that page as usual. Clearing history leaves favorites and the current tab’s Back and Forward navigation intact.

## Review a page

- **Resize:** Drag the pane divider to change the page's viewport. Select the dimensions for desktop, tablet, mobile, rotation or a custom size. **Fit pane** resumes automatic sizing.
- **Interact:** Tap to click, swipe to scroll, hold to drag and pinch to magnify the stream. For a phone keyboard or an input method such as Chinese, focus a field on the page, choose **Insert text** (keyboard icon), type locally and select **Insert**.
- **Inspect:** Open **Developer tools** for recent console messages, network summaries and errors. Choose **Elements** and click to inspect a selector, bounds and computed styles without activating the element.
- **Annotate:** Hover to see an element’s outline, name and dimensions. Click or tap to select it without activating it, or drag to select a rectangle. You can change the selection without losing your new comment. Review the crop and save the comment. **Send to Pi** sends the saved comments with their images, page paths, coordinates and available element details. A large element can cover the entire viewport. Unsent comments are local to the pane; send them before switching conversations or closing it.

## Access and privacy

Chromium runs on the server, with its sandbox enabled, not in your personal Chrome profile. It can reach local and private services on the server's network. Use test accounts. The pane requires permission to message the session and hands-on access to **This device**. Agents need **Work** on that device. People who can message Pi may still ask it to browse, even without direct pane access. Disable **Browser tools** in Settings where this is inappropriate. Remote machines and sandbox workspaces are not supported.

Each conversation, including each subagent, has independent temporary tabs and sign-ins. Closing its last tab, 30 minutes of inactivity or restarting the plugin discards the Chromium browser and site data, but not your local history or favorites. Hiding the pane does not close the tabs. Sent messages and images remain in the transcript.

**Pause Pi** blocks this conversation's browser tools, including pending results, until a person resumes them. It doesn't block other people, running page scripts or separate tools such as a shell. Check what's visible before resuming: Pi can read the page, see full URLs and capture the entire viewport. The plugin does not expose arbitrary JavaScript evaluation or project file transfers.

## Development

Run `npm test -w packages/browser` from the repository root. Real-engine tests skip if Chromium is missing. To include them and run the desktop and mobile Pi Roam integration tests:

```sh
npm exec -- playwright install chromium --no-shell
npm test -w packages/browser
npm run test:e2e -w packages/browser
```

## Credits

Adapted under the [MIT license](LICENSE) from [Mario Zechner's Pi Roam Browser fork](https://github.com/badlogic/pi-roam-browser/tree/ba5356b5fca80b7d4a5b411d1d3b521f32c2d56a) of [Roland Kákonyi's original plugin](https://github.com/rolandkakonyi/pi-roam-browser). This plugin uses `narumiruna.browser` and the `narumiruna__browser__tools` namespace.
