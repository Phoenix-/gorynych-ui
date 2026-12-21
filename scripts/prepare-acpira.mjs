import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const vendor = join(root, 'vendor');
const target = join(vendor, 'acpira');
const revision = '18c7e6628cf3dc4d3457dc1ca14fa76fc9f44651';
const source = 'https://github.com/hotic/acpira.git';
const paths = ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'tsconfig.base.json', 'packages/ui', 'packages/shared', 'packages/plugin-ui', 'LICENSE', 'THIRD_PARTY_NOTICES.md'];
function run(cmd, args, cwd = root) {
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' && /\.cmd$/i.test(cmd) });
  if (r.error || r.status !== 0) throw new Error(`${cmd} failed: ${r.error?.message ?? r.status}`);
}
function hashes(dir, prefix = '') {
  const result = {};
  for (const entry of readdirSync(join(dir, prefix), { withFileTypes: true }).sort((a,b) => a.name.localeCompare(b.name, 'en'))) {
    const p = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) Object.assign(result, hashes(dir, p));
    else if (entry.isFile()) result[p] = createHash('sha256').update(readFileSync(join(dir, p))).digest('hex');
    else throw new Error(`Unexpected entry: ${p}`);
  }
  return result;
}
function verify(dir) {
  const manifest = JSON.parse(readFileSync(join(dir, '.provenance.json'), 'utf8'));
  if (manifest.revision !== revision || manifest.source !== source) throw new Error('Unexpected provenance; refusing to overwrite vendor/acpira');
  for (const [file, hash] of Object.entries(manifest.files)) {
    if (!existsSync(join(dir,file)) || createHash('sha256').update(readFileSync(join(dir,file))).digest('hex') !== hash) throw new Error(`Modified source: ${file}; refusing to overwrite`);
  }
}
mkdirSync(vendor, { recursive: true });
if (!existsSync(target)) {
  const stage = mkdtempSync(join(vendor, '.acpira-stage-'));
  try {
    const gitdir = join(stage, 'git');
    const out = join(stage, 'out');
    mkdirSync(out);
    let repo = process.env.ACPIRA_ROOT;
    if (!repo) {
      run('git', ['init', '--bare', gitdir]);
      run('git', ['-C', gitdir, 'fetch', '--depth=1', source, revision]);
      repo = gitdir;
    } else repo = resolve(repo);
    const archive = join(stage, 'source.tar');
    run('git', ['-c', `safe.directory=${repo}`, '-C', repo, 'archive', `--output=${archive}`, revision, '--', ...paths]);
    run('tar', ['-xf', archive, '-C', out]);
    writeFileSync(join(out, '.provenance.json'), JSON.stringify({source, revision, files: hashes(out)}, null, 2) + '\n');
    renameSync(out, target);
  } finally { rmSync(stage, { recursive: true, force: true }); }
}
verify(target);
// npx installs the exact package manager version independently of PATH.
run(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['--yes', 'pnpm@10.28.2', 'install', '--frozen-lockfile', '--filter', '@acpira/ui...'], target);
const notices = join(target, 'notices');
mkdirSync(notices, {recursive:true});
for (const [name, path] of [['acpira-LICENSE.txt','LICENSE'],['acpira-THIRD_PARTY_NOTICES.md','THIRD_PARTY_NOTICES.md'],['inter-LICENSE.txt','node_modules/@fontsource-variable/inter/LICENSE'],['geist-LICENSE.txt','node_modules/@fontsource-variable/geist/LICENSE'],['katex-LICENSE.txt','node_modules/katex/LICENSE']]) {
  const from = join(target, path), to = join(notices, name);
  if (existsSync(to) && !readFileSync(to).equals(readFileSync(from))) throw new Error(`Modified notice: ${to}; refusing to overwrite`);
  if (!existsSync(to)) copyFileSync(from, to);
}
console.log(`Prepared Acpira ${revision} in ${target}`);
