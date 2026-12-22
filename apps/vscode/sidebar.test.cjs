'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { registerSidebar } = require('./sidebar.cjs');

function setup(list, open = () => {}) {
  const commands = {},
    listeners = [];
  let provider;
  const view = {
    visible: false,
    onDidChangeVisibility(fn) {
      listeners.push(fn);
      return { dispose() {} };
    },
    dispose() {},
  };
  class EventEmitter {
    constructor() {
      this.event = () => {};
    }
    fire() {}
    dispose() {}
  }
  class TreeItem {
    constructor(label, state) {
      this.label = label;
      this.collapsibleState = state;
    }
  }
  const vscode = {
    EventEmitter,
    TreeItem,
    ThemeIcon: class {
      constructor(id) {
        this.id = id;
      }
    },
    TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
    window: {
      createTreeView(id, options) {
        assert.equal(id, 'gorynychUi.sessions');
        provider = options.treeDataProvider;
        return view;
      },
    },
    commands: {
      registerCommand(name, fn) {
        commands[name] = fn;
        return { dispose() {} };
      },
    },
  };
  const context = { subscriptions: [] };
  registerSidebar(vscode, context, list, open);
  return {
    view,
    commands,
    context,
    provider,
    show() {
      view.visible = true;
      listeners.forEach((f) => f({ visible: true }));
    },
  };
}
const row = (agent, id, title, parent, cwd = '/project') => ({
  agent,
  session: {
    sessionId: id,
    title,
    cwd,
    ...(parent ? { _meta: { 'gorynych/parentSessionId': parent } } : {}),
  },
});
const tick = () => new Promise((resolve) => setImmediate(resolve));

test('loads only when visible and resolves late parents across scopes with distinct identities', async () => {
  let calls = 0,
    selected;
  const child = row('beta', 'child', 'Same', 'parent');
  const parent = row('alpha', 'parent', 'Same');
  const api = setup(
    async () => {
      calls++;
      return [child, parent, row('alpha', 'orphan', 'Orphan', 'missing')];
    },
    (r) => {
      selected = r;
    },
  );
  await api.commands['gorynychUi.refresh']();
  assert.equal(calls, 0);
  api.show();
  await tick();
  const [project] = api.provider.getChildren();
  const [p, orphan] = api.provider.getChildren(project);
  assert.equal(p.row, parent);
  assert.equal(orphan.row.session.sessionId, 'orphan');
  const [c] = api.provider.getChildren(p);
  assert.equal(c.row, child);
  assert.notEqual(api.provider.getTreeItem(c).id, api.provider.getTreeItem(p).id);
  await api.commands['gorynychUi.openSession'](c);
  assert.equal(selected, child);
});

test('flat ACP sessions, ambiguous parents and cycles remain reachable', async () => {
  const api = setup(async () => [
    row('a', 'same', 'One'),
    row('b', 'same', 'Two'),
    row('c', 'child', 'Child', 'same'),
    row('a', 'x', 'X', 'y'),
    row('b', 'y', 'Y', 'x'),
    row('a', 'flat', 'Flat'),
  ]);
  api.show();
  await tick();
  const nodes = api.provider.getChildren(api.provider.getChildren()[0]);
  assert.equal(nodes.length, 6);
  assert.ok(nodes.every((n) => n.children.length === 0));
});

test('refresh cancels stale results, retains previous data on failure and supports retry', async () => {
  const pending = [];
  const api = setup(
    (signal) => new Promise((resolve, reject) => pending.push({ signal, resolve, reject })),
  );
  api.show();
  const next = api.commands['gorynychUi.refresh']();
  assert.equal(pending[0].signal.aborted, true);
  pending[1].resolve([row('a', 'new', 'New')]);
  await next;
  pending[0].resolve([row('a', 'old', 'Old')]);
  await tick();
  assert.equal(api.provider.getChildren(api.provider.getChildren()[0])[0].row.session.sessionId, 'new');
  const fail = api.commands['gorynychUi.refresh']();
  pending[2].reject(new Error('offline'));
  await fail;
  assert.match(api.view.message, /offline/);
  assert.equal(api.provider.getChildren().length, 1);
  const retry = api.commands['gorynychUi.refresh']();
  pending[3].resolve([]);
  await retry;
  assert.equal(api.view.message, 'No sessions found.');
  api.context.subscriptions.forEach((s) => s.dispose());
});
