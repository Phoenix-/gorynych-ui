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
test('shared request followers opt in automatically unless read-only or explicitly disabled', async (t) => {
  const saved = new Map(),
    calls = [];
  const context = {
    subscriptions: [],
    workspaceState: { get: (k) => saved.get(k), update: async (k, v) => saved.set(k, v) },
  };
  const shared = { ...row('shared'), sharedRequests: true };
  const open = editors(
    context,
    mockPanel,
    (r, signal, emit, ask) =>
      new Promise((resolve) => {
        calls.push({ r, ask });
        emit({ type: 'snapshot' });
        emit({ type: 'activity', state: 'idle', readOnly: false });
        signal.addEventListener('abort', resolve);
      }),
    createSessionStore,
    async () => shared,
  );
  t.after(() => context.subscriptions.forEach((s) => s.dispose()));
  open(row('old'), 1);
  assert.equal(calls.at(-1).ask, undefined);
  open(
    {
      ...row('locked'),
      sharedRequests: true,
      session: { ...row('locked').session, _meta: { 'gorynych/interactivity': 'read-only' } },
    },
    1,
  );
  assert.equal(calls.at(-1).ask, undefined);
  const a = open(shared, 1);
  assert.equal(typeof calls.at(-1).ask, 'function');
  a.active = true;
  a.receive({ type: 'ownership', enabled: false });
  assert.equal(calls.at(-1).ask, undefined);
  a.dispose();
  const b = open(shared, 1, mockPanel('restored', 1));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls.at(-1).ask, undefined);
  b.active = true;
  b.receive({ type: 'ownership', enabled: true });
  assert.equal(typeof calls.at(-1).ask, 'function');
});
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
  assert.equal(open.activeRow(), undefined);
  b.active = true;
  assert.equal(open.activeRow().agent, 'b');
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
  assert.match(panel.messages.at(-1).failure, /Bridge lost/);
  assert.equal(panel.messages.at(-1).state.blocks.length, 4);
});
test('bridge loss restores a replacement replay and rejects stale events', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { calls, open } = harness(t);
  const a = open(row('a'), 1);
  a.active = true;
  a.receive({ type: 'ready' });
  const store = createSessionStore();
  const chunk = {
    sessionId: 's',
    update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'same' } },
  };
  store.apply(chunk);
  calls[0].emit({ type: 'snapshot', state: store.get('s') });
  calls[0].reject(new Error('EOF'));
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(1000);
  assert.equal(calls.length, 2);
  store.apply(chunk);
  calls[1].emit({ type: 'snapshot', state: store.get('s') });
  calls[0].emit({ type: 'update', notification: chunk });
  a.receive({ type: 'ready' });
  assert.equal(a.messages.at(-1).state.blocks.length, 2);
  assert.equal(a.messages.at(-1).failure, undefined);
  open.reconnect();
  assert.equal(calls[1].signal.aborted, true);
  assert.equal(calls.length, 3);
  calls[2].emit({ type: 'snapshot', state: null });
  assert.equal(a.messages.at(-1).state, undefined);
  a.dispose();
  t.mock.timers.tick(120000);
  assert.equal(calls.length, 3);
});
test(
  'real stdio EOF and fresh replay preserve exactly two identical chunks',
  { timeout: 15000 },
  async (t) => {
    const { observe } = await import('../../packages/gorynych/observer.ts');
    const path = require('node:path');
    const context = { subscriptions: [] };
    const done = Promise.withResolvers();
    let starts = 0;
    const open = editors(
      context,
      mockPanel,
      (_, signal, emit) =>
        observe(
          {
            command: process.execPath,
            args: [path.join(__dirname, '../observer/fixture.ts')],
            agent: ++starts === 1 ? 'disconnect' : 'recovered',
          },
          { kind: 'watch', sessionId: 'same-id', cwd: process.cwd() },
          signal,
          emit,
        ),
      createSessionStore,
    );
    t.after(() => context.subscriptions.forEach((s) => s.dispose()));
    const p = open({ agent: 'test', session: { sessionId: 'same-id' } }, 1);
    p.webview.postMessage = (m) => {
      if (m.type === 'updates' && m.updates.some((n) => n.update.content.text === 'after'))
        done.resolve();
      p.messages.push(m);
      return Promise.resolve(true);
    };
    p.receive({ type: 'ready' });
    await done.promise;
    assert.equal(starts, 2);
    assert.ok(p.messages.some((m) => m.failure?.includes('Retrying')));
    p.receive({ type: 'ready' });
    const restored = p.messages.at(-1);
    assert.equal(restored.failure, undefined);
    assert.deepEqual(
      restored.state.blocks.map((b) => b.update.content.text),
      ['history', 'live', 'live', 'after'],
    );
  },
);
test('each successful replay renews the retry budget, consecutive failures stay bounded', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { calls, open } = harness(t);
  const panel = open(row('a'), 1);
  panel.active = true;
  const drop = async (delay) => {
    calls.at(-1).reject(new Error('EOF'));
    await new Promise((resolve) => setImmediate(resolve));
    t.mock.timers.tick(delay);
  };
  for (let i = 0; i < 5; i++) {
    calls.at(-1).emit({ type: 'snapshot', state: null });
    await drop(1000);
    assert.equal(calls.length, i + 2);
  }
  await drop(2000);
  await drop(4000);
  await drop(60000);
  assert.equal(calls.length, 8);
  open.reconnect();
  assert.equal(calls.length, 9);
});
test('closing a restoring tab suppresses late discovery and further retries', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const lookup = Promise.withResolvers();
  let requests = 0,
    watches = 0;
  const panel = mockPanel('Original', 1);
  const open = editors(
    { subscriptions: [] },
    () => panel,
    () => {
      watches++;
    },
    createSessionStore,
    () => {
      requests++;
      return lookup.promise;
    },
  );
  open(row('a'), 1, panel);
  panel.receive({ type: 'ready' });
  panel.dispose();
  lookup.resolve(row('a'));
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(130000);
  assert.equal(requests, 1);
  assert.equal(watches, 0);
  assert.equal(panel.title, 'Original');
});
test('draft survives closing the original tab, stays scoped and clears on empty', (t) => {
  const saved = new Map(),
    context = {
      subscriptions: [],
      workspaceState: {
        get: (k) => saved.get(k),
        update: (k, v) => (v ? saved.set(k, v) : saved.delete(k)),
      },
    };
  const open = editors(
    context,
    mockPanel,
    (_, signal) => new Promise((resolve) => signal.addEventListener('abort', resolve)),
    createSessionStore,
  );
  t.after(() => context.subscriptions.forEach((s) => s.dispose()));
  const draft = {
    text: 'unfinished',
    drafts: [{ kind: 'image', mimeType: 'image/png', data: 'YWJj' }],
  };
  const first = open(row('a'), 1);
  first.receive({ type: 'draft', draft });
  first.dispose();
  const other = open(row('b'), 1);
  other.receive({ type: 'ready' });
  assert.equal(other.messages.at(-1).draft, undefined);
  const again = open(row('a'), 1);
  again.receive({ type: 'ready' });
  assert.deepEqual(again.messages.at(-1).draft, draft);
  first.receive({ type: 'draft', draft: { text: 'late', drafts: [] } });
  assert.deepEqual([...saved.values()], [draft]);
  again.receive({ type: 'draft', draft: { text: '', drafts: [] } });
  assert.equal(saved.size, 0);
});
test('new tab handoff waits for load, ownership toggle withdraws requests and passive reconnect stays passive', async (t) => {
  const context = { subscriptions: [] },
    calls = [];
  const open = editors(
    context,
    mockPanel,
    (_, signal, emit, ask) =>
      new Promise((resolve) => {
        calls.push({ signal, emit, ask });
        signal.addEventListener('abort', resolve);
      }),
    createSessionStore,
  );
  t.after(() => context.subscriptions.forEach((s) => s.dispose()));
  const handoff = Promise.withResolvers();
  const panel = open(row('a'), 1, undefined, handoff);
  panel.active = true;
  panel.receive({ type: 'ready' });
  calls[0].emit({ type: 'snapshot' });
  await handoff.promise;
  calls[0].emit({ type: 'activity', state: 'idle', readOnly: false });
  const pending = calls[0].ask('elicitation/create', {}, new AbortController().signal);
  panel.receive({ type: 'ownership', enabled: false });
  await assert.rejects(pending);
  assert.equal(calls[1].ask, undefined);
  assert.ok(calls[0].signal.aborted);
  calls[1].emit({ type: 'snapshot' });
  calls[1].emit({ type: 'activity', state: 'idle', readOnly: true });
  panel.receive({ type: 'ownership', enabled: true });
  assert.equal(calls.length, 2);
});

test('activity and unseen live text update the sidebar without marking replay or stale events unread', async (t) => {
  const statuses = [],
    calls = [],
    context = { subscriptions: [] };
  const open = editors(
    context,
    mockPanel,
    (row, signal, emit, inquiry) =>
      new Promise((resolve, reject) => {
        calls.push({ emit, inquiry, reject });
        signal.addEventListener('abort', () => resolve(), { once: true });
      }),
    createSessionStore,
    undefined,
    undefined,
    undefined,
    'local',
    undefined,
    (_, s) => statuses.push(s),
  );
  t.after(() => context.subscriptions.forEach((s) => s.dispose()));
  const panel = open({ ...row('a'), sharedRequests: true }, 1);
  panel.active = false;
  const { emit, inquiry, reject } = calls[0];
  const notification = {
    sessionId: 's',
    update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Hi' } },
  };
  const store = createSessionStore();
  store.apply(notification);
  emit({ type: 'snapshot', state: store.get('s') });
  emit({ type: 'activity', state: 'idle', readOnly: false });
  assert.deepEqual(statuses.at(-1), { state: 'idle', unread: false });
  const controller = new AbortController();
  const question = inquiry('elicitation/create', {}, controller.signal);
  assert.equal(statuses.at(-1).state, 'requires_action');
  controller.abort();
  await assert.rejects(question);
  assert.equal(statuses.at(-1).state, 'idle');
  emit({ type: 'activity', state: 'running', readOnly: false });
  emit({ type: 'update', notification });
  const count = statuses.length;
  emit({ type: 'update', notification });
  assert.equal(statuses.length, count);
  emit({ type: 'activity', state: 'idle', readOnly: false });
  assert.deepEqual(statuses.at(-1), { state: 'idle', unread: true });
  panel.active = true;
  panel.changed();
  assert.deepEqual(statuses.at(-1), { state: 'idle', unread: false });
  reject(Error('offline'));
  await new Promise((resolve) => setImmediate(resolve));
  emit({ type: 'activity', state: 'running' });
  assert.equal(statuses.at(-1).state, 'disconnected');
  panel.dispose();
  assert.equal(statuses.at(-1), undefined);
});
