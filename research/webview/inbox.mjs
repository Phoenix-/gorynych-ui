import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const width of [1420, 420]) {
    const p = await browser.newPage({ viewport: { width, height: 850 } });
    p.setDefaultTimeout(10000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(pathToFileURL('research/inbox/index.html').href);
    const click = async (text) => p.getByText(text, { exact: true }).first().click();
    await click('Open beside');
    assert.equal(await p.locator('article').count(), 2);
    await p.locator('article').last().getByText('Reconnect test ↗').click();
    await p.locator('article').last().locator('summary').click();
    if (width < 730) await click('☰ Sessions');
    await p.getByText('Unread 2', { exact: true }).waitFor();
    if (width < 730) await p.keyboard.press('Escape');
    await p.locator('.warn').waitFor();
    assert.equal(await p.locator('.warn').isVisible(), true);
    assert.equal(
      await p.evaluate(() =>
        [document.documentElement, ...document.querySelectorAll('article')].every(
          (e) => e.scrollWidth <= e.clientWidth,
        ),
      ),
      true,
    );
    if (process.env.INBOX_SCREENSHOTS)
      await p.screenshot({ path: 'node_modules/.qa/inbox-' + width + '.png' });
    await click('← ACP routing');
    await click('← Shared requests');
    assert.equal(await p.locator('article').count(), 2);
    if (width < 730) await click('☰ Sessions');
    await click('Blocked 1');
    await p.locator('.row').click();
    await click('Message · Decision needed');
    await p.getByText(/Which disposable session/).waitFor();
    assert.deepEqual(errors, []);
    await p.close();
    console.log('Inbox passed at ' + width);
  }
} finally {
  await browser.close();
}
