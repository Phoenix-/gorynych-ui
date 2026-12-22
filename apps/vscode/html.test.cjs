'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { webviewHtml } = require('./html.cjs');

const fixture = '<!doctype html><html><head><script type="module" src="./assets/index-a.js"></script><link rel="stylesheet" href="./assets/index-b.css"></head><body></body></html>';
const convert = html => webviewHtml(html, 'https://local.example', p => `https://local.example/${p}`);

test('synthetic build rewrites assets and restricts CSP', () => {
  const output = convert(fixture);
  assert.match(output, /default-src 'none'/);
  assert.match(output, /connect-src 'none'/);
  assert.match(output, /script-src https:\/\/local\.example/);
  assert.match(output, /worker-src blob: https:\/\/local\.example/);
  assert.doesNotMatch(output, /(?:src|href)="\.\/assets\//);
  assert.match(output, /src="https:\/\/local\.example\/assets\/index-a\.js"/);
  assert.match(output, /href="https:\/\/local\.example\/assets\/index-b\.css"/);
});

test('rejects missing head, missing asset, and traversing assets', () => {
  assert.throws(() => convert('<head></head>'), /Invalid webview build/);
  assert.throws(() => convert('<script src="./assets/a.js"></script>'), /Invalid webview build/);
  assert.throws(() => convert('<head><script src="./assets/../bad.js"></script></head>'), /Invalid asset path/);
});

test('escapes rewritten URI attributes', () => {
  const output = webviewHtml(fixture, 'local', () => 'local/a?x=1&y="two"');
  assert.match(output, /x=1&amp;y=&quot;two&quot;/);
});

test('workspace build, when present, is consumable', t => {
  const build = path.resolve(__dirname, '../../dist/webview/index.html');
  if (!fs.existsSync(build)) return t.skip('Webview build is not present');
  const output = convert(fs.readFileSync(build, 'utf8'));
  assert.match(output, /Content-Security-Policy/);
  assert.doesNotMatch(output, /(?:src|href)="\.\/assets\//);
});

test('extension source files are UTF-8 without a BOM', () => {
  for (const name of ['extension.cjs', 'html.cjs', 'package.json', 'README.md']) {
    const bytes = fs.readFileSync(path.join(__dirname, name));
    assert.notDeepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], name);
    assert.equal(Buffer.from(new TextDecoder('utf-8', { fatal: true }).decode(bytes)).compare(bytes), 0, name);
  }
});

test('manifest parses as raw UTF-8 JSON', () => {
  const raw = fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8');
  const manifest = JSON.parse(raw);
  assert.equal(manifest.main, './extension.cjs');
  const ids = manifest.contributes.commands.map((item) => item.command);
  for (const id of ['openFixture', 'newSession', 'drafts', 'follow', 'reconnect'])
    assert.ok(ids.includes('gorynychUi.' + id));
  assert.equal(new Set(ids).size, ids.length);
});
