# ACP observer client

`withClient(stream, { meta, onUpdate, signal }, run)` initializes an ACP v1
connection and runs the callback with an `ObserverClient`. `init` contains the
initialize response; `list(cwd?)` collects all pages using opaque cursors;
`load(sessionId, cwd)` requests a session replay. Updates are registered before
initialize and delivered synchronously in receive order, including during load.
The caller routes updates by session ID and maintains session state. The API
exposes no prompt or other write controls. `meta` is passed as initialize `_meta`
without interpretation.

List and load each require their advertised agent capability. Errors propagate;
abort or connection closure rejects pending operations. The caller owns the
transport and must abort the supplied signal when its transport disconnects.
The SDK connection is closed when the callback completes. Do not retain the API
or start operations beyond the callback lifetime. This does not cancel arbitrary
work started by the callback.

The SDK 2.15.0 stable v1 typed update handler parses with a stripping schema;
the client registers a raw parser for updates to preserve extension fields, with
basic envelope validation. The SDK still performs its own routing validation.
Unknown update variants may therefore be rejected by that SDK; this client does
not promise forward compatibility with arbitrary protocol extensions.
