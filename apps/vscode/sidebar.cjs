'use strict';

const path = require('node:path');
const { organize, registerLibrary, isArchived } = require('./library.cjs');

// A parent ID has no agent qualifier. Only resolve it when it is unambiguous.
function buildTree(rows) {
  const nodes = rows.map((row) => ({ kind: 'session', row, children: [] }));
  const byId = new Map();
  for (const node of nodes) {
    const id = node.row.session.sessionId;
    const matches = byId.get(id) || [];
    matches.push(node);
    byId.set(id, matches);
  }
  const parents = new Map();
  for (const node of nodes) {
    const id = node.row.session._meta?.['gorynych/parentSessionId'];
    const matches = typeof id === 'string' ? byId.get(id) : undefined;
    if (matches?.length === 1 && matches[0] !== node) parents.set(node, matches[0]);
  }
  // Detach every member of a cycle; descendants can still attach to them.
  for (const node of nodes) {
    const seen = new Set();
    let cursor = node;
    while (cursor && !seen.has(cursor)) {
      seen.add(cursor);
      cursor = parents.get(cursor);
    }
    if (cursor) {
      let member = cursor;
      do {
        const next = parents.get(member);
        parents.delete(member);
        member = next;
      } while (member !== cursor);
    }
  }
  const projects = new Map();
  for (const node of nodes) {
    const parent = parents.get(node);
    if (parent) parent.children.push(node);
    else {
      const cwd = node.row.session.cwd || '';
      if (!projects.has(cwd)) projects.set(cwd, { kind: 'project', cwd, children: [] });
      projects.get(cwd).children.push(node);
    }
  }
  return [...projects.values()].sort((a, b) => a.cwd.localeCompare(b.cwd));
}

function statusKey(row) {
  return JSON.stringify([row.agent, row.session.sessionId]);
}

function decoration(row, live, stale) {
  const snapshot = row.session._meta?.['gorynych/sessionState'];
  const state = live?.state ?? (stale ? 'unknown' : snapshot?.state);
  const unread = live?.unread;
  const suffix = live ? (unread ? ' · Unread reply' : '') : ' · Last refresh';
  if (state === 'disconnected')
    return ['debug-disconnect', 'list.errorForeground', 'Disconnected' + suffix];
  if (state === 'requires_action')
    return ['bell', 'list.warningForeground', 'Action needed' + suffix];
  if (state === 'running')
    return [live ? 'loading~spin' : 'pulse', 'charts.blue', 'Working' + suffix];
  if (state === 'idle' && unread) return ['mail', 'charts.green', 'Idle · Unread reply'];
  if (state === 'idle') return ['circle-outline', 'descriptionForeground', 'Idle' + suffix];
  return [
    'comment-discussion',
    'descriptionForeground',
    'Activity unknown' + (unread ? ' · Unread reply' : ''),
  ];
}

function registerSidebar(vscode, context, list, open, library) {
  const activity = new Map(),
    nodes = new Map(),
    stale = new Set();
  function live(row) {
    return (
      activity.get(statusKey(row)) ??
      (row.subscribed
        ? {
            state:
              row.liveState ?? row.session._meta?.['gorynych/sessionState']?.state ?? 'unknown',
          }
        : undefined)
    );
  }
  function invalidate(node) {
    let root = node;
    while (parents.get(root)) root = parents.get(root);
    if (root.kind === 'archive') changed.fire(node);
    else changed.fire(root);
  }
  function summarize(item, folder) {
    if (folder.archived) return item;
    let running = 0,
      waiting = 0,
      unread = 0;
    const stack = [...folder.children];
    while (stack.length) {
      const child = stack.pop();
      const status = live(child.row);
      if (status?.state === 'requires_action') waiting++;
      else if (status?.state === 'running') running++;
      else if (status?.unread) unread++;
      for (const nested of child.children) stack.push(nested);
    }
    const summary = [
      waiting && waiting + ' waiting',
      running && running + ' active',
      unread && unread + ' unread',
    ]
      .filter(Boolean)
      .join(' · ');
    if (summary) {
      item.description = summary;
      item.tooltip = [item.tooltip || item.label, summary].join('\n');
      item.iconPath = new vscode.ThemeIcon(
        item.iconPath.id,
        new vscode.ThemeColor(
          waiting ? 'list.warningForeground' : running ? 'charts.blue' : 'charts.green',
        ),
      );
    }
    return item;
  }
  function updateStatus(row, next) {
    if (disposed) return;
    const key = statusKey(row);
    if (next) activity.set(key, next);
    else {
      activity.delete(key);
      stale.add(key);
    }
    const node = nodes.get(key);
    if (node) invalidate(node);
  }
  const changed = new vscode.EventEmitter();
  const parents = new WeakMap();
  let pending,
    revealId = 0;
  function valid(node) {
    return (
      !disposed &&
      node?.kind === 'session' &&
      node.row?.session &&
      nodes.get(statusKey(node.row)) === node
    );
  }
  let roots = [],
    controller,
    generation = 0,
    disposed = false;
  const provider = {
    onDidChangeTreeData: changed.event,
    getChildren: (element) => (element ? element.children : roots),
    getParent: (node) => parents.get(node),
    getTreeItem(element) {
      if (element.kind === 'group' || element.kind === 'archive') {
        const archive = element.kind === 'archive';
        const item = new vscode.TreeItem(
          archive ? 'Archive' : element.group.name,
          element.children.length
            ? vscode.TreeItemCollapsibleState.Collapsed
            : vscode.TreeItemCollapsibleState.None,
        );
        item.id = archive ? 'archive' : JSON.stringify(['group', element.group.instanceId]);
        item.iconPath = new vscode.ThemeIcon(archive ? 'archive' : 'folder-library');
        item.contextValue = archive ? 'archive' : 'serviceGroup';
        item.description = String(element.count ?? element.children.length);
        return archive ? item : summarize(item, element);
      }
      if (element.kind === 'project') {
        const label = element.cwd
          ? path.win32.basename(element.cwd.replace(/\/$/, '')) || element.cwd
          : 'Other sessions';
        const item = new vscode.TreeItem(
          label,
          element.archived || catalog?.grouped
            ? vscode.TreeItemCollapsibleState.Collapsed
            : vscode.TreeItemCollapsibleState.Expanded,
        );
        item.id = JSON.stringify([element.archived ? 'archivedProject' : 'project', element.cwd]);
        item.description = element.cwd;
        item.tooltip = element.cwd || 'Sessions without a project';
        item.iconPath = new vscode.ThemeIcon('folder');
        return summarize(item, element);
      }
      const { agent, session } = element.row;
      const item = new vscode.TreeItem(
        session.title || session.sessionId,
        element.children.length
          ? vscode.TreeItemCollapsibleState.Collapsed
          : vscode.TreeItemCollapsibleState.None,
      );
      item.id = JSON.stringify(['session', agent, session.sessionId]);
      item.contextValue = parents.get(element)?.kind === 'session' ? 'childSession' : 'session';
      if (element.row.archive)
        item.contextValue += isArchived(element.row) ? '.restore' : '.archive';
      if (
        element.row.groupable &&
        !isArchived(element.row) &&
        parents.get(element)?.kind !== 'session'
      )
        item.contextValue += '.move';
      item.description = agent;
      const key = statusKey(element.row);
      const [icon, color, label] = decoration(element.row, live(element.row), stale.has(key));
      item.accessibilityInformation = { label: [item.label, agent, label].join(', ') };
      item.tooltip = [
        session.title || session.sessionId,
        label,
        agent,
        session.cwd,
        session.sessionId,
      ]
        .filter(Boolean)
        .join('\n');
      item.iconPath = new vscode.ThemeIcon(icon, new vscode.ThemeColor(color));
      item.command = {
        command: 'gorynychUi.openSession',
        title: 'Open Session',
        arguments: [element],
      };
      return item;
    },
  };
  const view = vscode.window.createTreeView('gorynychUi.sessions', { treeDataProvider: provider });
  function refresh() {
    if (view.visible && !disposed) return startLoad();
  }
  function startLoad() {
    const task = load();
    pending = task;
    return task.finally(() => {
      if (pending === task) pending = undefined;
    });
  }
  let catalog,
    retry,
    attempts = 0;
  function replace(next) {
    attempts = 0;
    catalog = next;
    if (library)
      void vscode.commands.executeCommand('setContext', 'gorynychUi.hasGroups', !!next.grouped);
    roots = organize(next.rows, next.groups, buildTree);
    nodes.clear();
    stale.clear();
    const stack = [...roots];
    while (stack.length) {
      const node = stack.pop();
      if (node.row) nodes.set(statusKey(node.row), node);
      for (const child of node.children) {
        parents.set(child, node);
        stack.push(child);
      }
    }
    view.message = roots.length ? undefined : 'No sessions found.';
    changed.fire();
  }
  function afterChange(agent, service, action) {
    if (action.kind !== 'archive') return refresh();
    if (catalog?.service !== service) return;
    catalog.reconcile();
    const row = nodes.get(JSON.stringify([agent, action.sessionId]))?.row;
    if (!row || isArchived(row) === action.archived) return;
    row.session._meta = { ...row.session._meta, 'gorynych/archived': action.archived };
    replace(catalog);
  }
  function stop() {
    ++generation;
    clearTimeout(retry);
    controller?.abort();
    pending = undefined;
    catalog = undefined;
    for (const node of nodes.values()) if (node.row.subscribed) node.row.subscribed = false;
  }
  async function load() {
    stop();
    const current = generation;
    controller = new AbortController();
    const { signal } = controller;
    if (!roots.length) view.message = 'Loading sessions…';
    function failed(error) {
      if (disposed || current !== generation || signal.aborted) return;
      stop();
      view.message =
        'Could not load sessions: ' + String(error?.message || error) + '. Refresh to retry.';
      changed.fire();
      if (library && view.visible)
        retry = setTimeout(refresh, Math.min(30000, 1000 * 2 ** Math.min(5, attempts++)));
    }
    if (!library) {
      try {
        const rows = await list(signal);
        if (!signal.aborted) replace({ rows, groups: [] });
      } catch (error) {
        failed(error);
      }
      return;
    }
    // Resolve navigation on the first complete catalog. The feed lives until hide/refresh.
    await new Promise((resolve) => {
      signal.addEventListener('abort', () => resolve(), { once: true });
      const publish = (event) => {
        if (signal.aborted || disposed) return;
        if (event.type === 'catalog') {
          replace(event);
          resolve();
        } else if (event.type === 'activity') {
          const key = JSON.stringify([event.agent, event.id]);
          const node = nodes.get(key);
          if (node?.row.subscribed) {
            if (node.row.liveState === event.state) return;
            node.row.liveState = event.state;
            if (!activity.has(key)) invalidate(node);
          }
        }
      };
      void library.watch(signal, publish).then(() => failed(Error('Catalog disconnected')), failed);
    });
  }
  async function reveal(row) {
    if (!row || disposed) return;
    const request = ++revealId;
    const key = statusKey(row);
    // VS Code can resolve the focus command before its visibility event arrives.
    // Start discovery independently and let the visibility event reuse the same request.
    if (!view.visible) await vscode.commands.executeCommand('gorynychUi.sessions.focus');
    if (disposed || request !== revealId) return;
    if (!pending && (!view.visible || !nodes.has(key))) startLoad();
    while (pending && !disposed && request === revealId) await pending;
    if (disposed || request !== revealId) return;
    const node = nodes.get(key);
    if (!node) {
      vscode.window.showWarningMessage(
        view.message || 'This session is not in the current catalog.',
      );
      return;
    }
    await view.reveal(node, { select: true, focus: true });
  }
  const subscriptions = [
    changed,
    view,
    view.onDidChangeVisibility(({ visible }) => {
      if (visible && !pending) void refresh();
      if (!visible && library) stop();
    }),
    vscode.commands.registerCommand('gorynychUi.refresh', refresh),
    vscode.commands.registerCommand('gorynychUi.openSession', (element) =>
      valid(element) ? open(element.row) : undefined,
    ),
    vscode.commands.registerCommand('gorynychUi.openBeside', (element) =>
      valid(element) ? open(element.row, vscode.ViewColumn.Beside) : undefined,
    ),
    vscode.commands.registerCommand('gorynychUi.openParent', (element) => {
      const parent = parents.get(element);
      if (valid(element) && valid(parent)) return open(parent.row);
    }),
    {
      dispose() {
        disposed = true;
        stop();
      },
    },
  ];
  context.subscriptions.push(...subscriptions);
  if (library) registerLibrary(vscode, context, library.change, () => catalog, valid, afterChange);
  if (view.visible) void refresh();
  return { view, updateStatus, reveal };
}

module.exports = { registerSidebar };
