# Gorynych UI

A VS Code client for the [Agent Client Protocol](https://agentclientprotocol.com/) (ACP).
Browse [Gorynych](https://github.com/Phoenix-/gorynych) sessions in a sidebar
and follow conversations in independent editor tabs.

## Try the development preview

The development extension follows live sessions via the local Gorynych bridge.
The [headless observer](apps/observer/README.md) also works independently.
For offline testing, the browser playground and extension demo use synthetic
conversations rendered by [Acpira](https://github.com/hotic/acpira).
Use **Gorynych: New Session** to choose an agent and folder. Compose text, drop
text files or supported images, complete slash commands and choose an advertised model.
New sessions receive questions here. In an existing conversation use **Requests off**
to opt in to permissions and forms. See the [extension guide](apps/vscode/README.md)
for turn controls, recovery and local draft storage.

Use Git, Node.js 26 with npm and a Windows shell. From the repository root run

```powershell
npm run bootstrap
npm run verify
```

Bootstrap needs network access to GitHub and the npm registry on first use. It
prepares a pinned Acpira workspace under `vendor/acpira` and installs the SDK
fixture dependencies separately. The root package includes the ACP client and TypeScript tooling.

- Run `npm run playground` and open the local address it prints.
- Follow the [VS Code development instructions](apps/vscode/README.md) to open the
  session tree or try the offline demo. Build a local VSIX with `npm run package:vsix`.

## Follow development

- [Architecture and decisions](docs/architecture.md)
- [Observer verification scenarios](docs/observer-verification.md)
- [Third-party notices](THIRD_PARTY_NOTICES.md)
- [Milestones](https://github.com/Phoenix-/gorynych-ui/milestones) and [Foundation issues](https://github.com/Phoenix-/gorynych-ui/milestone/1)
