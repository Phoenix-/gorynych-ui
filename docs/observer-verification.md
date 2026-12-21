# Observer verification

This is a test plan for issues [#6](https://github.com/Phoenix-/gorynych-ui/issues/6)
through [#9](https://github.com/Phoenix-/gorynych-ui/issues/9). It records expected
behavior, not a claim that the tests have run.

## Connection choice

The [stdio bridge](https://github.com/Phoenix-/gorynych/blob/3a35105/src/Gorynych.Service/AcpBridge.cs)
adds an agent scope and owns a resumable link. A single bridge cannot supply a
complete cross-agent tree. Start with two scoped fixture streams. Compare merging
scoped catalogs with using an unscoped service connection before implementing
discovery. A direct pipe client would also need to handle endpoint identity,
service availability and recovery. Do not layer a second recovery loop over a
bridge that is still reconnecting.

## Deterministic scenarios

Use synthetic fixtures and a controllable transport. Record outgoing calls as
well as the final UI state. Do not use wall-clock delays to order messages.

| Scenario | Stimulus | Pass condition |
| --- | --- | --- |
| Standard client | Omit all Gorynych metadata and disable optional capabilities | Show a flat catalog when listing is supported. Never issue an unsupported method. |
| Partial tree | Deliver a grandchild, then its parent on another scope, then the root on page two | Every entry stays reachable and appears once. Reparenting preserves selection and the open tab. |
| Native subagent | Replay an opted-in subagent announcement and nested updates | Route blocks to the owning transcript. Do not call session/load on the nested ID. |
| Identity | Repeat a session ID on two endpoints. Change a title and reconnect one endpoint. | Two distinct tabs survive. Neither the title nor a transient connection ID determines identity. |
| Interleaving | Start two loads. Interleave updates before both replies and reuse a tool ID across sessions. | Each transcript matches its own ordered stream. A late reply cannot erase an update. |
| Recovery | Break the stream during a tool call. Append a result and two identical text chunks. | After recovery compare with uninterrupted replay. The result appears once and both chunks survive. |
| Reader position | Scroll up in one editor while both receive updates | The first editor keeps the visible anchor. The other follows the tail. |
| Disposal | Close one editor while a turn is running and open it again | No cancellation or prompt is sent. No stale listener duplicates new content. |

## Two-client acceptance

Use an isolated service and a deterministic adapter capable of asking for a
permission and a form. Attach the interactive client first, then the observer.
Verify the observer sends boolean false for gorynych/requests in initialize
metadata on each new Gorynych connection. Check the interactive client receives
both requests and can answer each once. Disconnect it and trigger a new request.
The request should wait until an eligible client reconnects. A visible transcript
alone does not establish correct request routing.

Capture the endpoint mode, versions, event counts, input bytes, time to first
visible content and time to catch up. Keep private transcripts out of test output.
See the [service protocol](https://github.com/Phoenix-/gorynych/blob/3a35105/docs/service-protocol.md)
for load, resume, request ownership and native subagent behavior.
