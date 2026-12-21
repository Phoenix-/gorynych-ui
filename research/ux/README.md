# Session navigation research

Open `index.html` directly in a modern browser. All content and state are synthetic and local; there is no server, dependency, persistence, or network activity.

## Design

The connection owns session identity; production keys must include the endpoint and agent as well as the session ID. The tree shows actual Gorynych sessions, including three levels across agents. A `parentSessionId` associates a child with its parent only when that parent can be resolved in the appropriate connection scope. Keep unresolved children openable in a clearly labeled section; never guess a parent from a matching ID on another connection. Native ACP subagent previews remain embedded transcript content, not session tree entries or independently openable editors.

Enter or click reveals an existing editor regardless of group; opening an unseen session uses the focused group. Split moves the current session to a second group. Closing a tab only closes the view. Dots indicate unread activity and clear on reveal; the prototype treats reveal as read, but production must define the event cursor and multi-client semantics. Arrow keys move focus or expand/collapse, Enter and Space reveal. Focus and selection are distinct from opening until activation.

Disconnect preserves last-known content and visibly marks continuity as unverified. Reconnect leaves the warning in place until the explicit “Simulate reconciliation” action; this is a fixture control, not a real reconciliation. A production reconnect must reconcile updates before asserting continuity. Scroll and embedded preview state are retained per session while switching groups. At narrow widths the sidebar compresses and editor groups stack; labels truncate rather than implying a different hierarchy. Observer mode intentionally offers no prompt or approval controls.

## Review scenarios

1. Expand/collapse Release readiness and Investigate build; use arrows and Enter to open Inspect generator. Open it again and verify there is one tab.
2. Open Investigate build, expand its embedded native preview, then split it. Select Release readiness, then select Investigate build again: the second group is revealed. Close a tab and confirm the session remains in the tree.
3. Reveal a dotted session to clear its unread dot. Select the unresolved-parent session and check its explanation. Disconnect and reconnect to inspect the continuity notice; use “Simulate reconciliation” to clear it.
4. Resize below 700px and 440px; inspect stacked editors, tree truncation and keyboard focus.

Visual direction references Acpira's VS Code host and token styling at revision `18c7e6628cf3dc4d3457dc1ca14fa76fc9f44651` (https://github.com/hotic/acpira), as recorded in `docs/architecture.md`; this mockup imports no third-party code or assets. Connection, session and transcript content are invented. The prototype is a design study, not a VS Code extension or ACP implementation; it does not validate real service state, editor integration, screen readers, or reconnect behavior.


Run the synthetic state interaction checks with `node research/ux/test.cjs`. These use a minimal DOM stub and do not replace browser, visual, keyboard focus, or accessibility testing.
