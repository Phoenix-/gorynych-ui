# VS Code fixture transcript (development only)

From the repository root, prepare dependencies and build the webview:

```powershell
npm run bootstrap
npm run build
node --test "apps/vscode/*.test.cjs"
```

Bootstrap requires Git and registry access on first use; see the root README for
prerequisites. The extension reads `dist/webview/index.html` and its relative
`./assets/` build outputs. Rebuild and reload the development window after changes.
No external service, agent or credential is needed.

Launch a separate VS Code development window from the repository root with a
new isolated profile and extension directory. The explicit flag is honored only
in extension development mode and opens two independent editor panels:

```powershell
$workspace = (Get-Location).Path
$profile = Join-Path $env:TEMP ("gorynych-ui-qa-" + [guid]::NewGuid())
$env:GORYNYCH_UI_TWO_PANELS = '1'
try {
    code --new-window --user-data-dir (Join-Path $profile 'user-data') `
        --extensions-dir (Join-Path $profile 'extensions') `
        --extensionDevelopmentPath (Join-Path $workspace 'apps/vscode')
} finally {
    Remove-Item Env:GORYNYCH_UI_TWO_PANELS -ErrorAction SilentlyContinue
}
```

Omit the flag to launch without automatic panels. Use **Gorynych: Open Fixture
Transcript** from the Command Palette for additional panels; close, split or
move them using native editor controls. The extension has no connection or
message bridge. Each panel hosts its own webview. A strict CSP permits local
build resources and blob workers, blocks network connections and forbids forms
and base URLs. File handling and application behavior are those of the fixture
playground, not live session management. The temporary profile is left in place
for inspection; remove it only when no longer needed.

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
