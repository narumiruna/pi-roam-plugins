# GitHub

Browse GitHub.com issues, pull requests and Actions beside a Pi Roam conversation. Only Pi owners can use this pane.

## Quick start

1. Install Git and the [GitHub CLI](https://cli.github.com/) on the machine running the Pi server. Make sure `gh` is on the server's PATH and signed in to GitHub.com as the server's operating-system user (`gh auth login --hostname github.com`). Use an account with read access to the repositories and Actions logs you need. Do not paste credentials into Pi.
2. From the repository root, run `npm ci` and `pi-roam plugin install ./packages/github`. Choose **Apply** if prompted.
3. In a session, choose **+ → GitHub** or press **Ctrl+K** (**Cmd+K** on macOS) and search for **GitHub**.

With one recognized GitHub.com remote, the pane opens its issues. If there are several, choose one. Use **Other repository…** to enter `owner/repository` manually. Detection reads local Git remote URLs from the conversation's working directory on **This device**. It doesn't run Git or `gh` on an SSH or Radius machine. For a remote session, enter the repository by hand. Requests still use the Pi server's GitHub identity.

## Browse and reference

- **Issues**, **Pull requests** and **Actions** remember separate searches and status filters while the pane stays on the same repository. Search matches only loaded rows. Choose **Load more** to include older results. GitHub returns pull requests in issue batches too; a batch can contain no issues even when more pages exist.
- Follow explicit links from an issue to a PR and its workflow runs. The path above the details takes you back to any earlier item or the original list. In the pane, press **/** to search a list, **Enter** in search to open the first match and **Esc** in details to go back. Use the link on the item number for the full GitHub page, including discussions or changes omitted here.
- Descriptions, comments and reviews render Markdown, including tables, alerts and expandable sections. Task lists are read-only. Remote images appear as links instead of loading automatically.
- For a failed run the pane requests a limited excerpt from the first failed job. Expand **All jobs** and a job to inspect its steps and request its log. Log output can be incomplete or unavailable. Check the run on GitHub if logs expired, the output is too large or a step can't be identified.
- **Preview reference** lets you edit the text before **Insert into draft** adds it to this conversation. Review private details and logs before inserting or sending. If the pane can't identify one matching composer, copy the text manually. The plugin doesn't send messages automatically.

## What the pane loads

Lists request 30 items at a time. Issue and PR details include the latest 30 comments and 20 reviews, up to 30 labels, assignees and linked items per connection, and up to 100 checks and files. Descriptions stop at 32,000 characters and individual comments and reviews at 4,000. The pane follows links within the selected repository only.

A run shows up to 100 jobs for the selected attempt. Each log excerpt shows the last 8,192 characters of the requested output, with terminal control sequences removed. The CLI can download a larger log archive on the server to produce the excerpt. A single CLI call stops after 20 seconds or 8 MiB of output. The reference preview starts with the source and up to 3,000 characters of the description or failure excerpt.

## Access and troubleshooting

The plugin makes read-only GitHub requests on demand, not on a timer. It doesn't post comments, merge PRs or re-run workflows. It keeps browsing state in the pane, not the transcript. Text you insert becomes part of your normal Pi draft. The plugin doesn't send GitHub credentials to the browser.

If the repository isn't detected after changing remotes, use **Detect repositories again** or enter the name. Use **Refresh GitHub** to reload the current view. For missing data, confirm the account, repository name and permissions on the Pi server. Issues, PRs and Actions can have different access rules. If rate-limited, wait before retrying. Some connections aren't reported by GitHub; the pane won't infer them from matching branch names.
