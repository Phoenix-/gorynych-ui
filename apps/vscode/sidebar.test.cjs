'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { registerSidebar } = require('./sidebar.cjs');

function setup(list, open = () => {}, library) {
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
    ViewColumn: { Beside: -2 },
    TreeItem,
    ThemeIcon: class {
      constructor(id, color) {
        this.id = id;
        this.color = color;
      }
    },
    ThemeColor: class {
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
      async executeCommand(name) {
        if (name === 'setContext') return;
        assert.equal(name, 'gorynychUi.sessions.focus');
        if (view.delayVisibility) return;
        view.visible = true;
        listeners.forEach((f) => f({ visible: true }));
      },
      registerCommand(name, fn) {
        commands[name] = fn;
        return { dispose() {} };
      },
    },
  };
  const context = { subscriptions: [] };
  const { updateStatus, reveal } = registerSidebar(vscode, context, list, open, library);
  return {
    view,
    commands,
    updateStatus,
    reveal,
    context,
    provider,
    hide() {
      view.visible = false;
      listeners.forEach((f) => f({ visible: false }));
    },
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
  assert.equal(
    api.provider.getChildren(api.provider.getChildren()[0])[0].row.session.sessionId,
    'new',
  );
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

test('native status is scoped, live updates override snapshots and closure drops stale activity', async () => {
  const a = row('a', 's', 'One'),
    b = row('b', 's', 'Two');
  a.session._meta = { 'gorynych/sessionState': { state: 'running' } };
  const api = setup(async () => [a, b]);
  api.show();
  await tick();
  const item = (index = 0) => {
    const [root] = api.provider.getChildren();
    return api.provider.getTreeItem(api.provider.getChildren(root)[index]);
  };
  assert.equal(item().iconPath.id, 'pulse');
  assert.match(item().tooltip, /Last refresh/);
  const identity = item().id;
  for (const [state, unread, icon] of [
    ['running', false, 'loading~spin'],
    ['requires_action', true, 'bell'],
    ['idle', true, 'mail'],
    ['idle', false, 'circle-outline'],
    ['disconnected', false, 'debug-disconnect'],
    ['unknown', false, 'comment-discussion'],
  ]) {
    api.updateStatus(a, { state, unread });
    assert.equal(item().id, identity);
    assert.equal(item().label, 'One');
    assert.equal(item().description, 'a');
    assert.equal(item().iconPath.id, icon);
    assert.ok(item().iconPath.color.id);
    assert.equal(item().accessibilityInformation.label.includes('Unread reply'), unread);
    assert.equal(item(1).iconPath.id, 'comment-discussion');
  }
  api.updateStatus(a, { state: 'idle' });
  await api.commands['gorynychUi.refresh']();
  assert.equal(item().iconPath.id, 'circle-outline');
  api.updateStatus(a, undefined);
  assert.equal(item().iconPath.id, 'comment-discussion');
  await api.commands['gorynychUi.refresh']();
  assert.equal(item().iconPath.id, 'pulse');
});

test('native navigation resolves actual parents, opens beside and ignores stale commands', async () => {
  const opened = [];
  const parent = row('a', '1', 'Parent'),
    child = row('b', '2', 'Child', '1');
  const api = setup(
    async () => [parent, child, row('b', '3', 'Missing', 'absent')],
    (...args) => opened.push(args),
  );
  const { provider, commands, view } = api;
  const calls = [];
  view.reveal = async (item, options) => calls.push({ item, options });
  await api.reveal(row('b', '2', 'Restored'));
  const [project] = provider.getChildren();
  const [root, orphan] = provider.getChildren(project);
  const [nested] = provider.getChildren(root);
  assert.deepEqual(calls, [{ item: nested, options: { select: true, focus: true } }]);
  assert.equal(provider.getParent(nested), root);
  assert.equal(provider.getParent(root), project);
  assert.equal(provider.getParent(project), undefined);
  assert.equal(provider.getTreeItem(nested).contextValue, 'childSession');
  assert.equal(provider.getTreeItem(orphan).contextValue, 'session');
  commands['gorynychUi.openParent'](nested);
  commands['gorynychUi.openBeside'](nested);
  commands['gorynychUi.openParent'](orphan);
  commands['gorynychUi.openBeside'](project);
  await commands['gorynychUi.refresh']();
  commands['gorynychUi.openParent'](nested);
  commands['gorynychUi.openBeside'](nested);
  assert.deepEqual(opened, [[parent], [child, -2]]);
});

test('only the latest reveal wins across a concurrent catalog refresh', async () => {
  const requests = [],
    selected = [];
  const api = setup(() => new Promise((resolve) => requests.push(resolve)));
  api.view.reveal = async (node) => selected.push(node.row.agent);
  api.show();
  const a = row('a', 'same', 'A'),
    b = row('b', 'same', 'B');
  const first = api.reveal(a);
  const refresh = api.commands['gorynychUi.refresh']();
  const next = api.reveal(b);
  requests[1]([a, b]);
  await refresh;
  requests[0]([a]);
  await Promise.all([first, next]);
  assert.deepEqual(selected, ['b']);
});

test('focus can resolve before visibility without losing selection or loading twice', async () => {
  const target = row('a', '1', 'Target');
  let count = 0,
    resolve,
    selected;
  const api = setup(() => {
    count++;
    return new Promise((done) => {
      resolve = done;
    });
  });
  api.view.delayVisibility = true;
  api.view.reveal = async (node) => {
    selected = node.row;
  };
  const pending = api.reveal(target);
  await tick();
  assert.equal(count, 1);
  api.show();
  assert.equal(count, 1);
  resolve([target]);
  await pending;
  assert.equal(selected, target);
});

test('unopened session status stays live, nested children follow shared roots, archive remains separate', async (t) => {
  const watchers = [];
  const mutations = [];
  const a = row('a', '1', 'Parent'),
    b = row('b', '2', 'Child', '1'),
    c = row('a', '3', 'Closed', '1'),
    d = row('b', '4', 'Live', '3');
  const group = { groupId: 'g', instanceId: 'i', name: 'Shared' };
  const entries = [a, b, c, d].map((r) => ({
    ...r,
    subscribed: true,
    archive: true,
    groupable: true,
  }));
  entries[0].session._meta = { 'gorynych/attributes': { 'gorynych/group': { groupId: 'g' } } };
  entries[2].session._meta['gorynych/archived'] = true;
  let reconciliations = 0;
  const catalog = {
    type: 'catalog',
    groups: [group],
    rows: entries,
    service: 'svc',
    agent: 'a',
    grouped: true,
  };
  const api = setup(
    () => assert.fail(),
    () => {},
    {
      async watch(signal, emit) {
        watchers.push({ signal, emit });
        emit({ ...structuredClone(catalog), reconcile: () => reconciliations++ });
        await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }));
      },
      async change(...args) {
        mutations.push(args);
      },
    },
  );
  t.after(() => api.context.subscriptions.forEach((s) => s.dispose()));
  api.show();
  await tick();
  const { provider, commands } = api;
  const [folder, project, archive] = provider.getChildren();
  assert.equal(provider.getTreeItem(folder).label, 'Shared');
  assert.equal(provider.getTreeItem(archive).collapsibleState, 1);
  const [root] = folder.children;
  const [child] = root.children;
  assert.equal(provider.getTreeItem(root).contextValue, 'session.archive.move');
  assert.equal(provider.getTreeItem(child).contextValue, 'childSession.archive');
  const archived = archive.children[0].children[0];
  assert.equal(provider.getTreeItem(archived).contextValue, 'session.restore');
  assert.equal(project.children[0].row.session.sessionId, '4');
  assert.notEqual(provider.getTreeItem(project).id, provider.getTreeItem(archive.children[0]).id);
  const status = (state) => watchers[0].emit({ type: 'activity', agent: 'b', id: '2', state });
  status('running');
  assert.equal(provider.getTreeItem(folder).description, '1 active');
  assert.equal(provider.getTreeItem(child).iconPath.id, 'loading~spin');
  api.updateStatus(b, { state: 'idle' });
  status('requires_action');
  assert.equal(provider.getTreeItem(child).iconPath.id, 'circle-outline');
  api.updateStatus(b, undefined);
  assert.equal(provider.getTreeItem(child).iconPath.id, 'bell');
  assert.equal(provider.getTreeItem(folder).description, '1 waiting');
  await commands['gorynychUi.restore'](archived);
  assert.deepEqual(mutations, [['a', 'svc', { kind: 'archive', sessionId: '3', archived: false }]]);
  assert.equal(provider.getChildren().some((n) => n.kind === 'archive'), false);
  await commands['gorynychUi.restore'](archived);
  assert.equal(mutations.length, 1);
  const parent = provider.getChildren()[0].children[0];
  const restored = parent.children.find((n) => n.row.session.sessionId === '3');
  assert.equal(restored.children[0].row.session.sessionId, '4');
  await commands['gorynychUi.archive'](restored);
  assert.equal(provider.getChildren().at(-1).count, 1);
  assert.equal(reconciliations, 2);
  assert.equal(watchers.length, 1);
  assert.equal(watchers[0].signal.aborted, false);
  assert.equal(provider.getTreeItem(provider.getChildren()[0]).description, '1 waiting');
  api.hide();
  assert.ok(watchers[0].signal.aborted);
});
