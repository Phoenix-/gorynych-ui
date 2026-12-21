# Thread fixture playground

This offline playground renders synthetic normalized turns with Acpira's actual
`Thread`, styles and fonts. It does not connect to an agent or import local data.
The fixture exercises Markdown, code, read and edit tool calls, a diff and a
long scrollable transcript. Host actions are not implemented.

The fixture and presentation approach are adapted from the prior
`gorynych-preview` experiment, using [Acpira](https://github.com/hotic/acpira)
at commit `18c7e6628cf3dc4d3457dc1ca14fa76fc9f44651` (MIT; see
`vendor/acpira/LICENSE`). Acpira remains a presentation dependency.

After installing the vendored Acpira workspace's locked dependencies:

```sh
node scripts/build-ui.mjs
node scripts/build-ui.mjs --serve
```

The build produces `dist/webview/index.html` and relative `./assets/` URLs.
The optional server listens on localhost and prints its URL. To test against a
different complete checkout, set `ACPIRA_UI_ROOT` to its root before running
the command. This override also uses that checkout's installed dependencies.
