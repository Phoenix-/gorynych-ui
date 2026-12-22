'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { outbox } = require('./outbox.cjs');

test('config changes share the send gate; live model metadata wins over a late response', async () => {
  const task = Promise.withResolvers(),
    messages = [];
  const box = outbox(
    () => assert.fail(),
    () => task.promise,
  );
  const view = box.attach(
    'tab',
    { active: true },
    (m) => messages.push(m),
    () => ({}),
  );
  const configOptions = [{ id: 'model', category: 'model', currentValue: 'A' }];
  view.options(
    configOptions,
    [{ sessionUpdate: 'available_commands_update', availableCommands: [{ name: 'review' }] }],
    true,
  );
  view.update(idle);
  const ticket = view.model().ticket;
  view.receive({ type: 'configure', id: 'change', ticket, configId: 'model', value: 'B' });
  assert.equal(view.model().ticket, undefined);
  view.receive({ type: 'submit', id: 'duplicate', ticket, text: 'test' });
  assert.ok(messages.at(-1).error);
  view.metadata({
    sessionUpdate: 'config_option_update',
    configOptions: [{ ...configOptions[0], currentValue: 'C' }],
  });
  task.resolve(configOptions);
  await flush();
  assert.equal(view.model().configOptions[0].currentValue, 'C');
  assert.notEqual(view.model().ticket, ticket);
  assert.equal(view.model().commands[0].name, 'review');
  box.dispose();
});

const idle = { state: 'idle', readOnly: false };
const flush = () => new Promise((resolve) => setImmediate(resolve));
function harness(t) {
  const sends = [];
  const box = outbox((row, text, signal) => {
    const task = Promise.withResolvers();
    sends.push({ row, text, signal, ...task });
    return task.promise;
  });
  t.after(() => box.dispose());
  function tab(agent, active = true) {
    const row = { agent, session: { sessionId: 'same', cwd: '/p' } };
    const messages = [];
    const panel = { active };
    const view = box.attach(
      agent,
      panel,
      (m) => messages.push(m),
      () => row,
    );
    const submit = (text, ticket = view.model().ticket) =>
      view.receive({
        type: 'submit',
        text,
        ticket,
        id: 'local',
        agent: 'untrusted',
        sessionId: 'untrusted',
      });
    return { view, submit, messages, panel };
  }
  return { sends, tab, box };
}
test('only an active writable idle tab can send with its own single-use ticket', async (t) => {
  const { tab, sends } = harness(t);
  const a = tab('a'),
    b = tab('b');
  for (const status of [
    undefined,
    { state: 'running' },
    { state: 'unknown' },
    { state: 'requires_action' },
    { ...idle, readOnly: true },
  ]) {
    a.view.update(status);
    a.submit('blocked');
    assert.equal(a.view.model().ticket, undefined);
    assert.ok(a.messages.at(-1).error);
  }
  a.view.update(idle);
  b.view.update(idle);
  const ticket = a.view.model().ticket;
  b.submit('wrong', ticket);
  a.panel.active = false;
  a.submit('inactive', ticket);
  a.panel.active = true;
  a.submit('  ', ticket);
  assert.equal(sends.length, 0);
  a.submit(' exact text ', ticket);
  a.submit('twice', ticket);
  b.submit('second tab');
  assert.deepEqual(
    sends.map((s) => [s.row.agent, s.row.session.sessionId, s.text]),
    [
      ['a', 'same', ' exact text '],
      ['b', 'same', 'second tab'],
    ],
  );
  sends[0].resolve();
  await flush();
  a.submit('old ticket', ticket);
  assert.equal(sends.length, 2);
  assert.equal(b.view.model().pending, true);
});
test('failed or uncertain delivery preserves exact text across detach without retrying', async (t) => {
  const { tab, sends } = harness(t);
  const original = tab('a');
  original.view.update(idle);
  original.submit('line 1\nline 2');
  original.view.detach();
  const next = tab('a');
  next.view.update(idle);
  assert.equal(next.view.model().pending, true);
  sends[0].reject(Object.assign(new Error('EOF'), { uncertain: true }));
  await flush();
  const { recovery } = next.view.model();
  assert.equal(recovery.text, 'line 1\nline 2');
  assert.equal(recovery.uncertain, true);
  assert.equal(next.view.model().ticket, undefined);
  next.view.receive({ type: 'dismiss', id: 'stale' });
  assert.equal(next.view.model().ticket, undefined);
  next.view.receive({ type: 'dismiss', id: recovery.id });
  assert.ok(next.view.model().ticket);
  assert.equal(sends.length, 1);
});
test('a disconnect invalidates the ticket without aborting an accepted turn', (t) => {
  const { tab, sends, box } = harness(t);
  const a = tab('a');
  a.view.update(idle);
  const before = a.view.model().ticket;
  a.view.update();
  a.view.update(idle);
  a.submit('stale', before);
  assert.equal(sends.length, 0);
  a.submit('ok');
  a.view.update();
  assert.equal(sends[0].signal.aborted, false);
  box.dispose();
  assert.equal(sends[0].signal.aborted, true);
});
