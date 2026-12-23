# Client architecture

## First user journey

A developer starts work in Zed, opens the same conversation in VS Code and follows
a child session in a second editor group. An approval still reaches Zed. Closing
either editor leaves the running work intact.

## Proposed boundaries

| Component | Responsibility |
| --- | --- |
| ACP client | Transport, version negotiation, capabilities, requests and ordered updates |
| Session state | Reconcile history and live updates, track tool calls and connection state |
| Gorynych integration | Optional hierarchy, request routing, mailbox and assignment metadata |
| Presentation | Project session state into transcript and composer inputs |
| VS Code extension | Own connections, tree navigation, editor panels and editor integration |
| Browser playground | Exercise the same rendering components with reproducible local fixtures |

The extension owns connections independently of webview lifetimes. A panel can be
rebuilt from session state. The service and agent remain authoritative for history.
Acpira types stay at the presentation boundary. The client must be able to consume
standard ACP fixtures without Gorynych metadata. Direct third-party agents are useful
compatibility checks, outside the initial product scope.

## Observer behavior

For Gorynych connections, send `_meta["gorynych/requests"] = false` on
`initialize`. This opts out of interactive requests. The observer also withholds
prompt, cancel and other write controls. Loading a session can open it in the
underlying agent. Test this alongside an existing client before relying on passive
observation. See the [service protocol](https://github.com/Phoenix-/gorynych/blob/main/docs/service-protocol.md).

Subscribe to updates before issuing `session/load`. Route replay and live events
to the correct session even when requests overlap. Scope identities by endpoint
and agent where required. Preserve scroll position while reading earlier messages.
On reconnect, verify continuity and show uncertainty if the client cannot establish it.

## Sending a text prompt

The editor keeps its observer attached throughout the turn. Gorynych echoes a
user message to other clients of the session. A second scoped connection sends
one prompt after a successful ACP v1 `session/resume`. The observer therefore
receives the authoritative journal entry exactly as it would for a message from
Zed. No optimistic user block is inserted. The sender always opts out of requests.
This relies on Gorynych's current session state and interactivity metadata.

The host routes by the selected panel, checks its activity and issues a single-use
submission ticket. Changing sessions cannot redirect an in-flight message. Host
acceptance clears the submitted draft and lets the user type the next one.
Only a successful prompt response releases the retained message automatically.
Disconnect after dispatch leaves an uncertain result for manual reconciliation.
An idle snapshot is not a lock against another client racing to send.

## Interactive editors

Discovery uses the offered agent list from scoped initialization. A successful
`session/new` keeps the creator attached until the editor finishes `session/load`.
This protects an empty service draft during handoff. The host refreshes model
selectors on config updates and revalidates the selected value with a scoped
resume before changing it. It never lets the webview choose an executable or
supply an agent or session ID for a write.

New editors and writable followers of a service advertising
`agentCapabilities._meta["gorynych/sharedRequests"] = 1` register permission
and form handlers by default. An explicit per-session choice overrides the
default. Older services keep opt-in followers. This watch connection advertises form elicitation. Pending
requests use ephemeral IDs bound to that panel. Disconnect or withdrawal
invalidates them. A request never becomes interactive by replaying its transcript.
Steering requires both capability advertisements and an injected result. No
refusal falls back to starting a turn. Cancellation is a notification, followed
by a same-connection resume as a transport barrier.

The Vite adapter wraps Acpira's draft hook without editing imported sources.
VS Code workspace state holds unsent drafts independently of session history.
Queue intent exists only inside the live webview. See the [extension guide](../apps/vscode/README.md).

## Foundation decisions

The [import rehearsal](../research/import/README.md) established a working source
boundary at Acpira revision `18c7e6628cf3dc4d3457dc1ca14fa76fc9f44651`.
Materialize the pinned UI, shared and plugin UI packages under `vendor/acpira`
at bootstrap. Keep the upstream workspace layout and frozen dependency graph.
Keep application changes in this repository outside that generated directory.
Review source and notice changes before advancing the pin.

The [SDK investigation](../research/sdk/README.md) supports starting with the
official TypeScript SDK and ACP v1. Keep the experimental v2 entrypoint out of
the observer path. A future negotiation layer must distinguish successful v1
selection from malformed v2 data before choosing a response validator.

The [composer experiment](../research/composer/README.md) showed that a shell
layer is required for completion popovers. Treat the upstream draft cache as
temporary. Preserve drafts independently of panel lifetimes before enabling
interactive work.

Use the [navigation study](../research/ux/README.md) for session identity and
focus behavior. Opening an already visible session reveals its existing group.
Only Gorynych child sessions get independent editors. Native subagent previews
stay within the owning session. Preserve the reader's position across changes
in other groups and show uncertainty until a reconnect has been reconciled.

## Implementation status

The extension reads the compiled observer from `dist/client`. Opening the
sidebar starts a paginated, scoped catalog query. An unambiguous parent ID
attaches its children across adapters. Missing, ambiguous and cyclic parents
leave reachable project roots. Session identities are local to the configured
endpoint and keyed by adapter and session ID.

The visible tree owns a passive scoped ACP connection per advertised adapter. It subscribes
before listing, reconciles activity by epoch and revision, and coalesces catalog invalidations.
Service groups require the service-wide capability on both sides. Archive inclusion is explicit
on every page. Catalog and group edits use the same service identity and never load a session.
After archive or restore succeeds, the sidebar moves the session locally and schedules
a background read on the existing connections. A read already in progress cannot
overwrite the confirmed edit.
Active and archived trees resolve parents independently. Open editors take precedence for
their own live status and local unread hints.

Each editor holds one observer and session store. Replay and live updates use
the same fold. A ready or newly visible panel receives a replacement snapshot
including the latest tool occurrences. The host batches subsequent notifications
in order and updates hidden sessions in memory. Disposal detaches that observer.
The bridge owns service reconnect. If the bridge itself exits after a successful load,
the editor retries with bounded backoff and replaces the entire state from
a fresh replay. VS Code tab restoration resolves the saved agent and session
ID through the current catalog. No transcript is saved in webview state.

The browser playground and VS Code use the same Acpira Thread in `dist/webview`.
The presentation adapter maps structured tools, thoughts and Markdown.
Acpira's cursor fold mode keeps intermediate replies visible when tools follow
them. An observer does not own the active prompt, so a tool at the tail should
never imply that the entire turn has finished. Diffs
retain common edges and show the middle as a replacement. Multiple disjoint
changes may overcount changed lines. Non-text attachments fall back to text.
The [verification plan](observer-verification.md) covers outstanding two-client
acceptance. The local VSIX stages the client, webview, runtime dependencies and notices.
