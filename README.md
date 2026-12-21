# Gorynych UI

A VS Code client for the [Agent Client Protocol](https://agentclientprotocol.com/) (ACP).
The goal is to browse [Gorynych](https://github.com/Phoenix-/gorynych) sessions in a sidebar
and follow conversations in independent editor tabs.

## Try the development preview

The browser playground and VS Code extension display a synthetic transcript using
[Acpira](https://github.com/hotic/acpira)'s React component. No Rust engine, agent
credentials or running Gorynych service are needed. The [headless observer](apps/observer/README.md) can already list and follow
real sessions. The editor preview still uses synthetic data. Sending prompts is out of scope here.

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
  same build in editor tabs. There is no published VSIX yet.

## Follow development

- [Architecture and decisions](docs/architecture.md)
- [Observer verification scenarios](docs/observer-verification.md)
- [Third-party notices](THIRD_PARTY_NOTICES.md)
- [Milestones](https://github.com/Phoenix-/gorynych-ui/milestones) and [Foundation issues](https://github.com/Phoenix-/gorynych-ui/milestone/1)
