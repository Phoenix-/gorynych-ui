import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const pkg = (name) => JSON.parse(readFileSync(join(root, name, 'package.json'), 'utf8'));
const manifest = pkg('apps/vscode');
const stage = mkdtempSync(join(tmpdir(), 'gorynych-vsix-'));
const copy = (name, dest = name) => cpSync(join(root, name), join(stage, dest), { recursive: true });
try {
  execFileSync(process.execPath, [join(root, 'scripts/check-attribution.mjs'), '--check-output'], {
    stdio: 'inherit',
  });
  for (const name of ['extension', 'editors', 'outbox', 'new-session', 'requests', 'sidebar', 'library', 'html'])
    copy('apps/vscode/' + name + '.cjs');
  for (const asset of ['icon.svg', 'icon.png']) copy('apps/vscode/' + asset, asset);
  for (const theme of ['light', 'dark']) copy(`apps/vscode/logo-on-${theme}.svg`);
  for (const file of ['index.html', 'assets', 'notices']) copy('dist/webview/' + file);
  for (const file of [
    'acp-client/index',
    'gorynych/observer',
    'gorynych/catalog',
    'gorynych/prompt',
    'gorynych/scoped',
    'gorynych/config',
    'gorynych/interaction',
    'gorynych/turn',
    'session-state/index',
    'transport/index',
  ])
    copy('dist/client/' + file + '.js');
  writeFileSync(join(stage, 'dist/client/package.json'), JSON.stringify({ type: 'module' }));
  copy('THIRD_PARTY_NOTICES.md');
  manifest.main = './apps/vscode/extension.cjs';
  manifest.repository = { type: 'git', url: 'https://github.com/Phoenix-/gorynych-ui.git' };
  manifest.license = 'UNLICENSED';
  manifest.dependencies = pkg('.').dependencies;
  for (const [name, version] of Object.entries(manifest.dependencies)) {
    const path = 'node_modules/' + name;
    if (pkg(path).version !== version) throw Error('Run npm ci before packaging');
    copy(path);
  }
  writeFileSync(join(stage, 'package.json'), JSON.stringify(manifest, null, 2));
  copy('apps/vscode/README.md', 'README.md');
  const output = resolve(root, 'dist', manifest.name + '-' + manifest.version + '.vsix');
  // Run npm through Node so paths with spaces work without a shell on Windows.
  execFileSync(
    process.execPath,
    [
      process.env.npm_execpath,
      'exec',
      '--yes',
      '--package=@vscode/vsce@4.1.1',
      '--',
      'vsce',
      'package',
      '--skip-license',
      '--out',
      output,
    ],
    { cwd: stage, stdio: 'inherit' },
  );
} finally {
  rmSync(stage, { recursive: true, force: true });
}
