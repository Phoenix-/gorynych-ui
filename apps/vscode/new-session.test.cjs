'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { registerNewSession } = require('./new-session.cjs');

function fixture({
  trusted = true,
  picks = [],
  folder,
  confirm = 'Create Session',
  discover = async () => ['agent'],
} = {}) {
  const calls = { errors: [], warnings: [], created: [], opened: [], prompts: [] };
  let command;
  const vscode = {
    commands: {
      registerCommand(name, fn) {
        assert.equal(name, 'gorynychUi.newSession');
        command = fn;
        return { dispose() {} };
      },
    },
    workspace: {
      isTrusted: trusted,
      workspaceFolders: [{ name: 'project', uri: { scheme: 'file', fsPath: '/project' } }],
    },
    window: {
      async showQuickPick(items) {
        calls.prompts.push(items);
        const index = picks.shift();
        return index === undefined ? undefined : items[index];
      },
      async showOpenDialog() {
        return folder ? [folder] : undefined;
      },
      async showInformationMessage(message) {
        calls.confirmation = message;
        return confirm;
      },
      async showWarningMessage(message) {
        calls.warnings.push(message);
      },
      async showErrorMessage(message) {
        calls.errors.push(message);
      },
    },
  };
  let create = async (...args) => {
    calls.created.push(args);
    return { sessionId: 's1', configOptions: [42] };
  };
  const context = { subscriptions: [] };
  const disposable = registerNewSession(
    vscode,
    context,
    discover,
    (...args) => create(...args),
    async (value) => calls.opened.push(value),
  );
  return {
    calls,
    vscode,
    run: () => command(),
    disposable,
    setCreate: (fn) => {
      create = fn;
    },
  };
}

test('discovers asynchronously, confirms choices, creates once and opens', async () => {
  const f = fixture({ picks: [0, 0] });
  await f.run();
  assert.match(f.calls.confirmation, /agent.*\/project/);
  assert.equal(f.calls.created.length, 1);
  assert.deepEqual(f.calls.created[0].slice(0, 2), ['agent', '/project']);
  assert.ok(f.calls.created[0][2] instanceof AbortSignal);
  assert.deepEqual(f.calls.opened, [
    { agent: 'agent', session: { sessionId: 's1', cwd: '/project' }, configOptions: [42] },
  ]);
});

test('requires trust and confirmation and accepts only local folders', async () => {
  const untrusted = fixture({ trusted: false });
  await untrusted.run();
  assert.equal(untrusted.calls.created.length, 0);
  assert.equal(untrusted.calls.warnings.length, 1);
  const cancelled = fixture({ picks: [0, 0], confirm: null });
  await cancelled.run();
  assert.equal(cancelled.calls.created.length, 0);
  const remote = fixture({ picks: [0, 1], folder: { scheme: 'remote', fsPath: '/remote' } });
  await remote.run();
  assert.equal(remote.calls.created.length, 0);
  assert.equal(remote.calls.errors.length, 1);
  const local = fixture({ picks: [0, 1], folder: { scheme: 'file', fsPath: '/chosen' } });
  await local.run();
  assert.equal(local.calls.created[0][1], '/chosen');
});

test('prevents concurrent calls and surfaces failures without retry', async () => {
  const f = fixture({ picks: [0, 0] });
  let reject;
  let count = 0;
  f.setCreate(() => {
    count++;
    return new Promise((_, r) => {
      reject = r;
    });
  });
  const pending = f.run();
  while (!reject) await new Promise((resolve) => setImmediate(resolve));
  await f.run();
  reject(new Error('offline'));
  await pending;
  assert.equal(count, 1);
  assert.match(f.calls.errors[0], /offline/);
  assert.equal(f.calls.warnings.length, 1);
});

test('disposal aborts an in-flight create', async () => {
  const f = fixture({ picks: [0, 0] });
  let signal, finish;
  f.setCreate((agent, cwd, s) => {
    signal = s;
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  const pending = f.run();
  while (!finish) await new Promise((resolve) => setImmediate(resolve));
  f.disposable.dispose();
  assert.equal(signal.aborted, true);
  finish({ sessionId: 's', configOptions: [] });
  await pending;
  assert.equal(f.calls.opened.length, 0);
});
