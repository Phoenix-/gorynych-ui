# Acpira import research

## Recommendation

Use a pinned source import of the three package directories `packages/ui`, `packages/shared`, and `packages/plugin-ui`, plus the root package manifest, pnpm workspace catalog and lockfile, `tsconfig.base.json`, `LICENSE`, and `THIRD_PARTY_NOTICES.md`. Preserve their layout. This is the smallest **package-level boundary demonstrated here**, not a proven minimal file-level closure. `Thread` imports shared transcript types and many UI modules; UI styles scan both UI and shared sources. File-level pruning would require maintaining a changing transitive graph including dynamic imports, CSS, workers and assets. The Vite build tree-shakes the resulting bundle but does not establish that unused source files can safely be deleted.

A pinned import makes review, licensing and local adaptation straightforward, but updates require an explicit upstream diff and conflict review. A subtree preserves upstream history and supports upstream merges, but Acpira is a monorepo and multiple interdependent package paths and root files make a single narrow subtree awkward; importing the whole tree adds unrelated Rust and shells. A submodule gives a clean commit pointer and upstream history but requires submodule-aware checkout, retains the whole repository and complicates local patches and release source packaging. Neither avoids maintaining the presentation adapter. Reconsider if upstream publishes supported independently versioned packages.

## Provenance and obligations

Source: https://github.com/hotic/acpira, revision `18c7e6628cf3dc4d3457dc1ca14fa76fc9f44651` (verified from the local Git object). The root MIT license identifies copyright 2026 hotic; retain its full text and copyright with imported source. Retain `THIRD_PARTY_NOTICES.md` for Acpira's visual effect ports and audit dependencies' own license and notice requirements, including bundled Inter, Geist and KaTeX fonts, before distribution. The staging script copies both upstream notices; it does not itself constitute a production import or a complete dependency license audit.

## Reproduction

Prerequisites: Git with the relevant upstream commits locally, tar, Node.js, and pnpm 10.28.2; access to the package registry or a populated pnpm store. Use empty paths outside the checkout for stages; the script refuses existing paths. From the repository root in PowerShell:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File research/import/rehearse.ps1 -Upstream <acpira-checkout> -Stage <empty-new-stage-old> -Revision 09747e8b9c8609286bcd8779531331d0f351d7b4
powershell -NoProfile -ExecutionPolicy Bypass -File research/import/rehearse.ps1 -Upstream <acpira-checkout> -Stage <empty-new-stage-new> -Revision 18c7e6628cf3dc4d3457dc1ca14fa76fc9f44651
git -C <acpira-checkout> diff --stat 09747e8b9c8609286bcd8779531331d0f351d7b4 18c7e6628cf3dc4d3457dc1ca14fa76fc9f44651 -- package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json packages/ui packages/shared packages/plugin-ui LICENSE THIRD_PARTY_NOTICES.md
```

The script exports tracked files from the specified commit using `git archive`, copies the synthetic fixture, installs the filtered workspace with the upstream frozen lockfile and runs Vite. It never uses the upstream working tree's node_modules, Rust, harness or private tools. Pass `-Pnpm <path-to-pnpm>` if pnpm is not in PATH. Inspect the diff, compare license and lockfile changes, build and test the adapter before updating a production pin. Keep staging directories for inspection or remove them explicitly when finished.

## Observations and limits

On Windows with Node 26.12.1 and pnpm 10.28.2, both revisions built from Git archive in separate clean stages. The three package trees changed across 78 files, including the transcript component (2,571 insertions and 675 deletions). The same fixture and build configuration worked at both revisions. Headless Chrome rendered one exchange with the expected user text and Markdown response in both production builds. The pinned build also showed the expected bold emphasis on visual inspection.

This rehearses a pin update with real UI changes. It does not exercise merge conflicts, long transcripts, TypeScript checking, packaging or VS Code integration. Keep local adaptations outside the imported tree. Vite reported CSS highlight optimizer warnings and large chunks. The pinned entry chunk was 2,042,619 bytes before compression. The initial install reported ignored tree-sitter build scripts. Verify dependency notices and bundled font licenses separately before distribution.
