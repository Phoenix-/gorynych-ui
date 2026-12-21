# ACP transport

`openTransport` opens a local Node named pipe / Unix socket path or starts a
stdio process without a shell. It returns an SDK ACP v1 NDJSON stream, a
`closed` promise that resolves on EOF, I/O error or explicit close, and an
idempotent `close`. Startup errors reject `openTransport`; subsequent I/O
errors surface through the stream. Abort closes the transport. Closing a stdio
transport terminates its direct child, not an arbitrary process tree. Stderr is
ignored and is never mixed into ACP output.

A pipe path is supplied in Node's platform-specific format. This generic
transport does **not** authenticate the endpoint: on Windows it does not check
the pipe owner or restrict server impersonation; on Unix it does not verify
peer credentials. A path alone is not proof of identity. Gorynych's stdio
bridge uses `ServicePipe`: it checks the Windows owner against the user's SID
or token default owner before sending, requests identification-only
impersonation, and uses `CurrentUserOnly` on Unix. Prefer that bridge for a
Gorynych service until equivalent endpoint policy is implemented. Its service
also restricts pipe access and rejects remote Windows pipe clients. See
Gorynych `docs/service-protocol.md` and `src/Gorynych.Acp/Hosting/ServicePipe.cs`.
The bridge may start the service according to its own policy; this transport does
not itself discover or start a service when opening a pipe.
