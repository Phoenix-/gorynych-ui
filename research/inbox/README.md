# Session inbox study

Open [index.html](index.html) directly in a browser. This standalone mock uses only synthetic data. Reset restores the scenario. It does not open a bridge or write session state.

## Walkthrough

1. In Shared requests, open ACP routing beside the parent. Select Reconnect test in the second editor and expand the report. The unread count falls by one. The delivery warning remains even though the work is done.
2. Follow the parent links twice. The second link focuses the existing Shared requests editor. Reopening a session restores its scroll position.
3. Filter by Blocked. Open Editor controls and read the decision request. Reading a message clears its unread marker. The assignment remains blocked.
4. At 420 px, open Sessions from the toolbar and use Escape to return. Split groups stack vertically.

## Integration choices to review

Keep the native VS Code tree and editor groups. In the transcript, show compact assignment cards, the sender and a summary before expanding the retained body. Represent task state, local reading and delivery evidence separately. A finished turn alone does not establish assignment completion. Do not retry an uncertain delivery on read.

This mock has one result per child, two groups, fixed sample states and in-memory read markers. It omits live commands, permission flows and reply composition. Production needs source-scoped session identities, stable message/report IDs, capability checks and safe rendering of untrusted data. The demo templates only accept hard-coded literals. Native ACP subagents stay inline.

Run the [browser checks](../webview/README.md) to repeat the navigation scenarios.
