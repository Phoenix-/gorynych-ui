# Browser checks

From the repository root, after bootstrap, with Chrome installed:

```sh
npm run build
npm ci --prefix research/webview --ignore-scripts --no-audit --no-fund
node research/webview/check.mjs
node research/webview/inbox.mjs
```

The first check loads the production webview through a synthetic VS Code message channel. It intercepts page requests locally. It covers permission withdrawal, queue invalidation on edit and disconnect, single submission on idle, steering while editing, Stop intent, hidden controls, slash completion and draft restoration including a dropped text file.

The second opens the standalone inbox study at two viewport sizes. Both scripts use temporary browser contexts. Neither launches an agent or accesses the user's editor profile. Stop is a notification. Verifying dispatch does not prove that a live agent stopped. Reload uses a simulated persisted draft. Extension storage and transport are covered separately by npm test.
