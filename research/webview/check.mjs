// Run from the repository root after npm run build. No live service or external network.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const html = await readFile('dist/webview/index.html', 'utf8');
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== 'https://fixture.test') return route.abort();
    if (url.pathname === '/')
      return route.fulfill({
        contentType: 'text/html',
        body: html.replace('<head>', '<head><meta name="gorynych-session">'),
      });
    return /^\/assets\/[\w.-]+$/.test(url.pathname)
      ? route.fulfill({ path: 'dist/webview' + url.pathname })
      : route.abort();
  });
  const commands = [{ name: 'review', description: 'Review synthetic changes' }];
  const running = {
    activity: 'running',
    blocked: 'Busy',
    readOnly: false,
    configOptions: [],
    commands,
    images: true,
  };
  const idle = { ...running, activity: 'idle', blocked: undefined, ticket: 'one' };
  const state = {
    type: 'state',
    agent: 'demo',
    cwd: '/work',
    sessionId: 'alpha',
    interactive: true,
    requests: [],
    steering: true,
    loaded: true,
    composer: running,
  };
  await page.addInitScript(() => {
    window.sent = [];
    window.acquireVsCodeApi = () => ({ postMessage: (m) => window.sent.push(m) });
  });
  const send = (m) =>
    page.evaluate((m) => window.dispatchEvent(new MessageEvent('message', { data: m })), m);
  const last = (type) => page.evaluate((t) => window.sent.filter((m) => m.type === t).at(-1), type);
  const button = (name) => page.getByRole('button', { name, exact: true });
  const field = page.locator('.session-input textarea');
  const reload = async (draft) => {
    await page.goto('https://fixture.test/');
    await page.waitForFunction(() => window.sent.some((m) => m.type === 'ready'));
    await send({ ...state, draft });
    await field.waitFor();
  };
  await reload();
  const permission = {
    id: 'p1',
    method: 'session/request_permission',
    params: {
      toolCall: { title: 'Synthetic tool' },
      options: [{ optionId: 'ok', name: 'Allow once' }],
    },
  };
  await send({ type: 'requests', requests: [permission] });
  await button('Allow once').waitFor();
  await send({ type: 'requests', requests: [] });
  await button('Allow once').waitFor({ state: 'hidden' });
  assert.equal(await last('answer'), undefined);
  await send({ type: 'requests', requests: [{ ...permission, id: 'p2' }] });
  await button('Allow once').click();
  assert.equal((await last('answer')).id, 'p2');
  await send({ type: 'requests', requests: [] });
  await field.fill('hold');
  await button('Queue draft').click();
  await field.fill('changed');
  await button('Queue draft').waitFor();
  await send({ type: 'composer', composer: idle });
  await button('Queue draft').waitFor({ state: 'hidden' });
  assert.equal(await last('submit'), undefined);
  await send(state);
  await button('Queue draft').click();
  await send({ ...state, failure: 'Disconnected' });
  await page.getByText('Queue cleared.', { exact: false }).first().waitFor();
  await send({ ...state, composer: idle });
  await button('Requests on').waitFor();
  assert.equal(await last('submit'), undefined);
  await send(state);
  await button('Queue draft').click();
  await send({ type: 'composer', composer: idle });
  await send({ type: 'composer', composer: idle });
  await page.waitForFunction(() => window.sent.some((m) => m.type === 'submit'));
  assert.equal(await page.evaluate(() => window.sent.filter((m) => m.type === 'submit').length), 1);
  const submission = await last('submit');
  assert.equal(submission.text, 'changed');
  await send({ type: 'receipt', id: submission.id });
  await send(state);
  await field.fill('steer');
  await button('Steer with draft').click();
  const turn = await last('turn');
  assert.equal(turn.action, 'steer');
  await field.fill('next');
  await send({ type: 'turnResult', id: turn.id });
  await button('Stop turn').click();
  assert.equal((await last('turn')).action, 'cancel');
  await send({ type: 'turnResult', id: (await last('turn')).id });
  await page.getByText('Stop requested', { exact: false }).first().waitFor();
  assert.equal(await field.inputValue(), 'next');
  await send({ ...state, steering: false });
  await button('Steer with draft').waitFor({ state: 'hidden' });
  await send({ ...state, composer: { ...running, readOnly: true } });
  await button('Stop turn').waitFor({ state: 'hidden' });
  await reload((await last('draft')).draft);
  assert.equal(await field.inputValue(), 'next');
  await send({ ...state, composer: idle });
  await field.fill('/rev');
  await page.getByText('Review synthetic changes', { exact: false }).first().waitFor();
  await field.press('Escape');
  await field.fill('notes');
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(['hello'], 'fixture.txt', { type: 'text/plain' }));
    document
      .querySelector('.session-input textarea')
      .dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: dt }));
  });
  await page.waitForFunction(() => window.sent.some((m) => m.draft?.drafts.length));
  await reload((await last('draft')).draft);
  await send({ ...state, composer: idle });
  await field.press('Enter');
  await page.waitForFunction(() => window.sent.some((m) => m.type === 'submit'));
  assert.match((await last('submit')).text, /notes[\s\S]*fixture.txt[\s\S]*hello/);
  assert.deepEqual(errors, []);
  console.log('Webview controls, draft restoration, slash menu and attachment passed.');
} finally {
  await browser.close();
}
