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

## Evidence and open decisions

The prototype used Acpira revision `18c7e6628cf3dc4d3457dc1ca14fa76fc9f44651`.
Its offline converter handled a subset of recorded updates. That experiment did
not test live reconnect, permission routing or composer integration.

Decide [how to import Acpira](https://github.com/Phoenix-/gorynych-ui/issues/1),
[which SDK capabilities to use](https://github.com/Phoenix-/gorynych-ui/issues/2),
[how to reuse the composer](https://github.com/Phoenix-/gorynych-ui/issues/3)
and [how to navigate sessions](https://github.com/Phoenix-/gorynych-ui/issues/4)
before fixing the workspace layout.
