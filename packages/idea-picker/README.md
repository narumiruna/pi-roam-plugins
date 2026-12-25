# Idea Picker

Compare ranked ideas beside a Pi Roam conversation. Each card shows the score out of 100, the benefit and the trade-off. Pi recommends the top card without selecting it for you.

## Quick start

From the repository root, run `npm ci` and `pi-roam plugin install ./packages/idea-picker`. Choose **Apply** if prompted.

In a session where you can send messages, ask Pi:

> Use Idea Picker to compare three layouts for my notes app. Let me pick one layout and any number of shortcuts in a second group.

When Pi presents the ideas, the picker opens beside the conversation. To reopen it later, use **Open** on the picker’s card in the conversation.

## Make a decision

- Switch tabs to answer each question independently. **Decide later** clears only that group.
- Choose **New ideas** to request alternatives for a group. Optionally say what should change. Once you send the request and Pi replaces that group, its new cards get fresh IDs and start unselected. Your other choices stay put.
- Select **Review** to check the exact message, then **Confirm and send** to post it to the original conversation. You can leave some groups undecided, but you need at least one choice or request for new ideas.

People with access to the picker can see the ideas. Unsent choices and feedback stay in browser storage for your account on this device. A confirmed message shares your preferences, not permission for Pi to implement them.
