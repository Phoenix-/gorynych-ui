import { readFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
const dir = resolve(dirname(fileURLToPath(import.meta.url)), '../vendor/acpira');
const mode = process.argv[2];
const output = resolve(dirname(fileURLToPath(import.meta.url)), '../dist/webview/notices');
if (mode && !['--copy', '--check-output'].includes(mode)) throw new Error('Unknown attribution option');
if (mode === '--copy') mkdirSync(output, { recursive: true });
const p = JSON.parse(readFileSync(join(dir, '.provenance.json'), 'utf8'));
if (p.source !== 'https://github.com/hotic/acpira.git' || p.revision !== '18c7e6628cf3dc4d3457dc1ca14fa76fc9f44651') throw new Error('Unexpected Acpira provenance');
const expected = { 'LICENSE': '05bb213a868ba5f754e76be1c11f0c214a59d8097137bb3a3c065d47a2ee56da', 'THIRD_PARTY_NOTICES.md': 'b003fedc5a9a90ff130ef6db311ffe8f5045251550087ca07f00d8dfb44b2129' };
for (const name of Object.keys(expected)) {
  const hash = createHash('sha256').update(readFileSync(join(dir,name))).digest('hex');
  if (!p.files[name] || hash !== p.files[name] || hash !== expected[name]) throw new Error(`Invalid ${name}`);
}
for (const [notice, original] of [['acpira-LICENSE.txt','LICENSE'],['acpira-THIRD_PARTY_NOTICES.md','THIRD_PARTY_NOTICES.md'],['inter-LICENSE.txt','node_modules/@fontsource-variable/inter/LICENSE'],['geist-LICENSE.txt','node_modules/@fontsource-variable/geist/LICENSE'],['katex-LICENSE.txt','node_modules/katex/LICENSE']]) {
  const bundled = join(output, notice);
  const a = readFileSync(join(dir,'notices',notice));
  if (!a.length || !a.equals(readFileSync(join(dir,original)))) throw new Error(`Invalid notice: ${notice}`);
  if (mode === '--copy') copyFileSync(join(dir, 'notices', notice), bundled);
  if (mode && !a.equals(readFileSync(bundled))) throw new Error(`Invalid bundled notice: ${notice}`);
}
console.log('Acpira provenance and notices verified.');
