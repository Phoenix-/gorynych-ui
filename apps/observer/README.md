# Headless observer

Use Node.js 26 and a trusted Gorynych.Service executable. From the repository
root, `npm ci --ignore-scripts` is sufficient for the CLI. No editor or Acpira
build is required. Example for PowerShell with the executable on PATH

```powershell
node apps/observer/main.ts list --agent codex-acp --cwd "$PWD"
node apps/observer/main.ts list --agent codex-acp --all
node apps/observer/main.ts show SESSION_ID --agent codex-acp
node apps/observer/main.ts watch SESSION_ID --agent codex-acp
```

Replace SESSION_ID and the adapter name with values from the catalog.
Use `--service PATH` for a specific executable. The default 120000 ms timeout
covers the entire initial catalog or replay. Set `--timeout MS` to change it.
Stop watch with Ctrl+C. Keep the output private. It may include complete user
messages, file contents, tool inputs and tool results.

Each connection launches `acp --agent NAME` and opts out of incoming
interactive requests with `gorynych/requests: false`. Loading may start a
session host. The observer never sends prompts, approvals or session cancels.
The bridge handles service authentication at the local pipe and owns its
recovery loop. If the bridge stream ends during watch, the command fails.
Run watch again for a fresh snapshot. No continuity is assumed across runs.

## Newline-delimited JSON

- `list` emits one catalog with rows of `{agent, session}`. It follows opaque
  cursors. `--all` opens a separate bridge for each advertised adapter,
  sequentially. This is a union of offered scopes at different times. Failure
  in one scope fails the command before the catalog is emitted.
- `show` finds the session directory by ID, or uses the absolute `--cwd`
  directly. It emits one snapshot with the load result and
  [session state](../../packages/session-state/README.md) (null for no updates).
- `watch` emits that snapshot followed by individual update records containing
  the ACP notification. Apply them in arrival order, including identical chunks.
  The initial snapshot is a projection, not a byte-for-byte journal.

Run `npm run typecheck` and `npm run test:observer` for offline checks.
The [ACP client](../../packages/acp-client/README.md) and
[transport](../../packages/transport/README.md) can also be used independently.
