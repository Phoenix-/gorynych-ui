import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTransport } from './transport.mjs';
test('mock keeps session and attachment snapshots independent', () => {
  const transport = createTransport();
  const attachments = [{kind: 'text', name: 'sample.txt', text: 'synthetic'}];
  transport.send('alpha', 'one', attachments);
  attachments[0].text = 'changed';
  transport.send('beta', 'two', []);
  const messages = transport.snapshot();
  assert.deepEqual(messages.map(x => x.session), ['alpha', 'beta']);
  assert.equal(messages[0].attachments[0].text, 'synthetic');
  messages[0].text = 'changed';
  assert.equal(transport.snapshot()[0].text, 'one');
});
