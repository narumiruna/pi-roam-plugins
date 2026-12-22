# Fonts

Choose your own fonts for Pi Roam’s interface, chat and prose, and code and terminals. Roam saves the names to your account. Each browser uses the fonts installed on its device, not the server or the machine running the shell.

## Setup

From the repository root, run `npm ci` and `pi-roam plugin install ./packages/fonts`. Choose **Apply** if prompted.

## Choose fonts

1. Open **Your settings → Fonts**, or press **Ctrl+K** (**Cmd+K** on macOS) and choose **Customize fonts**. In a terminal, use **Ctrl+Shift+K** off macOS.
2. Choose **Load installed fonts** and allow font access. Select **Browse** beside a field, search for a family (try `Nerd`), and select it to preview. Only the names you save go to Roam, not your list of installed fonts.
3. You can also type names directly. Separate fallback names with commas, for example `Inter, Noto Sans TC`. Choosing a different font from **Browse** replaces the first name and keeps the fallbacks.
4. Choose **Save**. To reset a field, clear it and save. To reset all three, choose **Restore defaults**, then **Save**.

Listing installed fonts requires a browser with Local Font Access (such as desktop Chrome or Edge) over HTTPS or localhost. If access is unavailable or denied, you can still type names and preview them.

For missing prompt symbols, install a monospaced [Nerd Font](https://www.nerdfonts.com/) on the device displaying Roam and enter its family name, for example `JetBrainsMono Nerd Font Mono`, under **Code and terminals**. The plugin does not download fonts.
