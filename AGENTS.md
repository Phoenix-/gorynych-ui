# Working on Gorynych UI

Read [the architecture](docs/architecture.md) and the relevant issue before editing.
Write repository text in English. Keep design decisions in docs and task status in GitHub Issues.

- Check the current ACP specification and SDK before extending the protocol. Use standard
  methods where possible. Isolate Gorynych metadata and extension methods.
- Keep the client core independent of VS Code, React and Acpira. Keep drafts and view state
  separate from authoritative session history.
- Run deterministic tests with synthetic or sanitized fixtures. Never commit real journals,
  credentials, local profiles or machine-specific paths.
- Use isolated editor profiles for manual verification. Do not edit harness configuration.
- Report which tests ran, what you observed in the UI and what remains unverified.
  Include attribution and pinned provenance when importing third-party code.
