# Acpira Composer research

This standalone browser experiment imports the actual Acpira `Composer` and styles, without copying third-party source. Reference: [Acpira](https://github.com/hotic/acpira), MIT license, commit `18c7e6628cf3dc4d3457dc1ca14fa76fc9f44651`. This is presentation research, not an ACP implementation. The mock records synthetic sends locally and has no network connection to an agent.

## Run

With Node and an Acpira checkout at the pinned revision, with its dependencies already installed, put `acpira` next to `gorynych-ui`. From the gorynych-ui root in PowerShell:

```powershell
node ../acpira/node_modules/vite/bin/vite.js --config research/composer/vite.config.mjs --host 127.0.0.1
node ../acpira/node_modules/vite/bin/vite.js build --config research/composer/vite.config.mjs
node --test research/composer/transport.test.mjs
node ../acpira/node_modules/typescript/bin/tsc -p research/composer/tsconfig.json
```

Open the local URL printed by Vite. Type distinct text in alpha and beta and switch back and forth. Drop a synthetic text file onto the composer, switch away and back, and send; the local mock shows the originating session, text, and staged attachment. Type `/rev` to inspect command completion; type `@exa` for the synthetic file search. Reload clears drafts and mock messages. Use synthetic data only. `ACPIRA_ROOT` can select another checkout for imports, but the Tailwind source scan and TypeScript configuration currently assume the sibling layout; use that layout for reliable styling and type checking.

## Findings

* `Composer` accepts session controls, advertised commands, file search, send, notices, stop, mode/config and compact callbacks. It can be imported unchanged along with its transitive UI, shared packages, styles and React dependencies. `AppearanceContext` has a default; appearance data attributes and CSS are needed for the intended styling. The component also reaches plugin slots, session title context, locale, editor context and the host bridge, so it is not an isolated text box.
* `useComposerDraft` keeps text and `Draft[]` in a module-level map keyed by `draftKey`, and switches state when the key changes. `resetKey` resets other field state. The map is webview memory, not authoritative history or durable storage; singleton sink and pending updates assume one main composer per webview. A product needs a separately owned draft store and deliberate scoping for multiple panels/endpoints.
* `collectDrafts` handles browser drops and paste: images become base64, small text becomes embedded text, other bounded files become base64 file drafts; workbench URIs and host paths become references. `droppedPathResolver` and `hostDragPaths` ask the desktop bridge for paths; ordinary browser drops cannot supply native paths. The actual host must stage bytes and translate drafts into prompt content; this mock only records them. Size limits and refused items are handled upstream.
* ShellLayerContext supplies a ref to the themed shell root: Popover.Portal renders nothing without it. Composer synchronizes its caret through onKeyUp and onSelect; the shell ref also supplies the overlay collision boundary.
* Slash.tsx filters advertised `commands` and host actions; `slashCommands.ts` detects and completes tokens, and the send callback receives the resulting text. Plugin buttons and actions can invoke `postMessage`; commands are not independently executed by this mock. `Mention` uses the asynchronous `onSearchFiles` callback and creates attachment references. The example search is synthetic.
* `editorContext.ts` owns module-level editor selection and external context sources, consumed after send; `main` and `shareSelection` enable offered chips. The shell supplies updates and decides ownership. This prototype does not simulate those sources, plugin frames, native drag paths, clipboard host APIs, or editor selection.
* `vscodeApi.ts` uses a singleton bridge (`postMessage`, optional file paths, clipboard and state); plugin components also use messages. This experiment provides only a logging `postMessage`. It does not claim that plugin commands, VS Code integration, durable drafts or transport errors work. Adapting the shell should expose explicit host services instead of making this UI the core.

## Verification status

Production Vite build and the synthetic mock transport unit test pass. The build emits upstream CSS `::highlight` optimizer warnings. The production build was verified in headless Chrome at 962 x 624. A synthetic text file and draft survived switching between alpha and beta. Sending alpha delivered its own text and file to the mock and left beta intact. Enter completed /rev to /review and selected example.txt for @exa. Both lists fit the viewport without page overflow. The shell must provide ShellLayerContext for the upstream completion popovers to mount. The TypeScript check passed against the pinned checkout. The unit test covers transport snapshots, not the upstream Composer's React lifecycle. No live agent, real journal or editor profile is used.
