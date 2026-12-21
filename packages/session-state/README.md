# Session state

`createSessionStore()` creates an independent store for one connection. Feed ACP v1
`SessionNotification` values in their observed order with `apply`. `get(sessionId)`
returns a detached JSON-serializable snapshot, or `undefined`; `reset(sessionId)`
forgets only that session. Inputs must be JSON values as on the ACP wire.

The snapshot contains `sessionId`, ordered `blocks`, `metadata`, and
`notificationMetadata`. Message blocks retain each complete ACP message or chunk,
including message IDs and content. They are not concatenated: consumers can group
chunks without losing interleaving or assuming missing IDs identify a message.
Tool blocks contain the ID, `started`, merged `details`, and `updateCount`, which
counts both starts and updates. Only the latest merged fields are retained, not
the update history. Structured content, raw input/output and unknown metadata are retained.
Other session updates are kept in `metadata` in arrival order, and notification-level
metadata in `notificationMetadata`. These separate arrays do not encode relative
ordering with blocks.

Tool updates attach to the latest block with the same ID in the same session.
An update before a start creates a provisional block at its arrival position; a
subsequent start fills missing fields without overwriting earlier updates. A later
start with the same ID creates another block. Non-null update fields replace prior
values; arrays replace rather than append. Raw input/output may explicitly be null.

Replay is a deterministic fold of received notifications, not a deduplicator or a
continuity guarantee. Before a full replay, reset that session; otherwise replayed
messages and starts are appended. The caller owns ordering, reconnection, and any
history/live overlap reconciliation. No network or UI is involved.
