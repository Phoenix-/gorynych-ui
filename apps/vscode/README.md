# Gorynych for VS Code (development)

Use VS Code 1.100 or newer. From the repository root run `npm run bootstrap`
once, then `npm run build` after source changes. The extension loads the
compiled Node client from `dist/client` and the Acpira webview from
`dist/webview`. Use a separate extension development window for testing.

```powershell
$profile = Join-Path $env:TEMP ("gorynych-ui-qa-" + [guid]::NewGuid())
code --new-window --user-data-dir (Join-Path $profile 'user-data') `
    --extensions-dir (Join-Path $profile 'extensions') `
    --extensionDevelopmentPath (Join-Path $PWD 'apps/vscode')
```

Open **Gorynych** in the Activity Bar. The Sessions view groups sessions by
project and resolves parents across all offered adapters after pagination.
Use the refresh action to discover new sessions. Select a row to open its
transcript, or to reveal the same editor in its existing group. Use VS Code's
**Move Editor into Next Group** to follow two different sessions side by side.

The local extension uses the Windows per-user Gorynych installation or
`Gorynych.Service` on PATH. Set `gorynychUi.servicePath` to an absolute path
to a trusted executable and `gorynychUi.agent` to an offered adapter if
`codex-acp` is unavailable. Reload the development window after configuration
changes. Both settings are application-scoped. No workspace executable is required.

Each editor uses an [observer](../observer/README.md) with interactive requests
disabled. Opening a session may start its host. The extension never sends a
prompt or a cancel. The stdio bridge owns service reconnection. If the bridge
exits, the tab retains the last transcript with a warning. Close and reopen for
a fresh replay. Simultaneous use with an interactive Zed client is still under
test. Do not rely on this preview for approval routing or durable tab restore.

## Offline QA

Set `$env:GORYNYCH_UI_DEMO = '1'` before the launch above to use a synthetic
three-level tree and two streaming tabs in development mode. No service is
contacted. Set `$env:GORYNYCH_UI_SMOKE = '1'` as well for a DOM test that
scrolls the first transcript back and checks the second follows its tail.
After the second update, inspect both records in the isolated profile.

```powershell
Get-ChildItem $profile -Recurse -Filter demo.jsonl | Get-Content
Remove-Item Env:GORYNYCH_UI_DEMO, Env:GORYNYCH_UI_SMOKE -ErrorAction SilentlyContinue
```

Both records should have `passed: true`, distinct session markers, Markdown
and an edit target. Only synthetic measurements are recorded. The smoke check
does not inspect pixels. Use **Gorynych: Open Fixture Transcript** for the
static playground. The separate `GORYNYCH_UI_TWO_PANELS=1` development flag
opens two static fixtures. Webviews cannot connect to the network.

## Provenance

This adapter is based on the local, untracked `gorynych-preview/vscode` proof
in the Acpira checkout at upstream revision
[`18c7e6628cf3dc4d3457dc1ca14fa76fc9f44651`](https://github.com/hotic/acpira/tree/18c7e6628cf3dc4d3457dc1ca14fa76fc9f44651).
That proof is not part of the upstream commit. Its inspected source files had
these SHA-256 hashes, which identify the exact local inputs:

- `extension.cjs`: `9c97f7eb4711b00a8fd0f291046d49a39438d0ac7efb6b4f48030940e73121f0`
- `html.cjs`: `bc603308f6eadee9674d8e799c3d009d73d33aefb94c038267c11ed84d67f649`
- `package.json`: `b24f03de550993d483481c7ff730e5379738a7d06cfe475a8c59ea6d3d2f104f`

The adapter changes the build path and command, gates the two-panel mode under
a new development-only flag, blocks `connect-src`, and adds synthetic tests.
Acpira is MIT licensed, copyright (c) 2026 hotic; see the repository's
`THIRD_PARTY_NOTICES.md` and the Acpira license in the prepared vendor notices.
