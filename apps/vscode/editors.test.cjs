'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { editors } = require('./editors.cjs');
const { createSessionStore } = require('../../packages/session-state/index.ts');

function mockPanel(title, viewColumn) {
  const panel = {
    title,
    viewColumn,
    visible: true,
    messages: [],
    reveal(column) {
      this.revealed = column;
    },
    webview: {
      onDidReceiveMessage(fn) {
        panel.receive = fn;
      },
      postMessage(m) {
        panel.messages.push(m);
        return Promise.resolve(true);
      },
    },
    onDidChangeViewState(fn) {
      this.changed = fn;
    },
    onDidDispose(fn) {
      this.dispose = fn;
    },
  };
  return panel;
}
const row = (agent) => ({ agent, session: { sessionId: 's', title: 'Same', cwd: '/p' } });
function harness(t) {
  const context = { subscriptions: [] };
  const calls = [];
  const open = editors(
    context,
    mockPanel,
    (r, signal, emit) =>
      new Promise((resolve, reject) => {
        calls.push({ r, signal, emit, reject });
        signal.addEventListener('abort', () => resolve(), { once: true });
      }),
    createSessionStore,
  );
  t.after(() => context.subscriptions.forEach((s) => s.dispose()));
  return { calls, open };
}
test('equal IDs on different adapters use distinct editors, reveal original group and detach separately', (t) => {
  const { calls, open } = harness(t);
  const a = open(row('a'), 1),
    b = open(row('b'), 2);
  assert.notEqual(a, b);
  assert.equal(open(row('a'), 2), a);
  assert.equal(a.revealed, 1);
  assert.equal(calls.length, 2);
  a.dispose();
  assert.ok(calls[0].signal.aborted);
  assert.equal(calls[1].signal.aborted, false);
  assert.notEqual(open(row('a'), 2), a);
});
test('replay before ready, tool patch, repeated live chunks and hidden tab recovery', async (t) => {
  const { calls, open } = harness(t);
  const panel = open(row('a'), 1);
  const { emit, reject } = calls[0];
  const store = createSessionStore();
  store.apply({
    sessionId: 's',
    update: { sessionUpdate: 'tool_call', toolCallId: 't', title: 'Edit' },
  });
  emit({ type: 'snapshot', state: store.get('s') });
  const update = (update) => emit({ type: 'update', notification: { sessionId: 's', update } });
  update({ sessionUpdate: 'tool_call_update', toolCallId: 't', status: 'completed' });
  assert.equal(panel.messages.length, 0);
  panel.receive({ type: 'ready' });
  const blocks = panel.messages[0].state.blocks;
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].details.status, 'completed');
  const chunk = { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'same' } };
  const received = Promise.withResolvers();
  panel.webview.postMessage = (m) => {
    panel.messages.push(m);
    received.resolve(m);
    return Promise.resolve(true);
  };
  update(chunk);
  update(chunk);
  const batch = await received.promise;
  assert.deepEqual(
    batch.updates.map((n) => n.update),
    [chunk, chunk],
  );
  panel.visible = false;
  panel.changed();
  update(chunk);
  panel.visible = true;
  panel.changed();
  assert.equal(panel.messages.at(-1).state.blocks.length, 4);
  panel.receive({ type: 'ready' });
  assert.equal(panel.messages.at(-1).state.blocks.length, 4);
  reject(new Error('Bridge lost'));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(panel.messages.at(-1).failure, 'Bridge lost');
  assert.equal(panel.messages.at(-1).state.blocks.length, 4);
});
