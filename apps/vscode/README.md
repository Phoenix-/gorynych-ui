# Gorynych for VS Code

## Local installation

Run `npm run bootstrap` then `npm run package:vsix` from the repository root.
Install the resulting file from `dist` with **Extensions: Install from VSIX**.
The local package includes the client, its pinned runtime dependencies,
the built webview and notices. No checkout or development flag is required
at runtime. Uninstall **Gorynych UI (Preview)** to remove the extension.

## Extension development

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

## Native session navigation

- Hover a session and click the split icon, or right-click and choose **Open Session to the Side**. Existing editors are focused in their own group. Each session keeps one observer.
- Right-click a child and choose **Open Parent Session**. This action appears only for an unambiguous parent in the current tree. Project folders and unresolved or cyclic links do not offer it.
- Use the tree icon on the session editor or **Gorynych: Reveal Active Session in Tree** to expand the path and select the session, even with the sidebar hidden.

## Archive and shared groups

The tree shows service groups in service order, then projects for ungrouped roots,
then a collapsed Archive organized by project. Roots within a folder are sorted
by recent activity. Descendants follow their visible parent. An archived parent
never hides an active child. Opening an archived session leaves it archived.

- Right-click a root session to move it to an existing or new shared group, or return it to its project.
- Use the Sessions menu to create an empty group. Right-click a group to rename it.
- Right-click a session to archive or restore just that session. Archiving asks for confirmation because reports to an archived parent wait for restoration. Running work continues.

Changes use the service catalog shared with other clients. Creating a group and assigning
the session are separate writes. A failed assignment can leave an empty group.
Unsupported actions are hidden. Follow Session searches active sessions. Tab restoration
and Reveal Active Session in Tree include archived ones.

## Session icons

The native Sessions tree uses the active VS Code product icons and theme colors.
Hover a row for its activity label. Screen readers also receive the agent and activity.

- A spinner means the service reports a running session. A pulse shows work at the last catalog refresh.
- A bell means input is needed. A disconnected plug marks a failed editor connection.
- An envelope means an idle editor received new agent text while inactive. Activating that tab clears the mark. History replay does not set it. This local hint lasts for the lifetime of the tab and says nothing about assignment completion or delivery.
- A circle means idle. A discussion icon means activity is unknown.

While visible, the tree follows activity across all advertised agents. Folder summaries
include running sessions, requests and local unread markers even when collapsed.
No transcript is loaded for status. Hiding the tree releases its passive connections.

## Start or continue a conversation

Choose **Gorynych: New Session** or **+** in Sessions. Pick an offered agent,
then a local folder, and confirm. The editor waits for the service to report
**Idle** before enabling send. Model and reasoning selectors follow the options
advertised by this session. A change refreshes the available choices. Permission
modes are outside these controls.

Type `/` to complete commands reported by the agent. Dropped text files are
included as labeled text. Sessions advertising image support can receive up to
eight PNG, JPEG, GIF or WebP images totaling 8 MiB encoded. Other binary files
are unsupported. The transcript may show an attachment placeholder.

## Permissions and turns

**Requests on** means this editor is eligible for permissions and forms. New
sessions start this way. When the service advertises shared requests, writable
followers also start with **Requests on**. All eligible clients can answer.
The first response withdraws the other copies. Older services still select
one recipient, so their followers start with **Requests off**. The toggle
reconnects the tab and saves the choice per workspace, endpoint, agent and
session. Switching off or closing the panel releases its outstanding requests.
If no client can answer, work can pause. Only act on a request after reviewing
its details. Unsupported form schemas can be declined or cancelled.

While working, **Stop turn** requests cancellation. Wait for the service's state
change. **Steer with draft** submits plain text into an advertised running turn.
**Queue draft** arms one plain-text message for the next idle state while the
editor has focus. Editing, disconnecting or closing disarms the queue. There is
no automatic retry after uncertain delivery. Recheck the transcript first.
A simultaneous message from another client may still be serialized by the service.
The bridge can retry an explicit service restart refusal.

## Drafts

VS Code stores unsent text and staged attachments locally in workspace state
under the service executable, adapter and session ID. This is ordinary editor
storage, not a secret store. A draft above 8 MiB retains its last saved version.
Use **Gorynych: Open Saved Draft** to recover a draft, including one whose empty
server session disappeared. Clear the editor and remove its attachments to
forget the saved draft. Host acceptance clears the sent draft. Failed submissions
remain available in memory until dismissed or the host exits. The
[headless observer](../observer/README.md) remains read-only.

## Reconnect and restoration

Use **Gorynych: Follow Session** to search the current catalog by title,
ID, agent or path. The webview serializer stores the agent and session ID separately from drafts. On tab restoration the extension resolves them against a fresh
catalog, obtains the current working directory, then loads the transcript.
During catalog outages restored tabs stay open. After automatic retries
are exhausted, reconnect the tab manually when the service is available. VS Code decides which tabs
to restore according to its own window settings.

The stdio bridge owns its resumable link. After an established bridge exits,
the editor keeps the visible history and tries a new bridge after 1, 2 and
4 seconds. The retry budget covers consecutive failures, including failed catalog
lookups on restoration. Successful replay and manual reconnect both reset it.
**Gorynych: Reconnect Active Session** detaches just that tab's observer and
starts a fresh replay. Both paths replace the old snapshot on success.
The extension does not cancel the agent's turn. A full replay can only
restore the history the service still retains.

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

The smoke test also types an independent draft in each editor, sends only from the second and checks the echo count. Both records should have `passed: true`, distinct session markers, Markdown
and an edit target. The text preceding the edit must remain visible outside
any Done fold. Only synthetic measurements are recorded. The smoke check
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
