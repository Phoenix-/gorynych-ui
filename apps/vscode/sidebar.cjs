'use strict';

const path = require('node:path');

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

function registerSidebar(vscode, context, list, open) {
  const changed = new vscode.EventEmitter();
  let allowed = new Set();
  let roots = [],
    controller,
    generation = 0,
    loaded = false,
    disposed = false;
  const provider = {
    onDidChangeTreeData: changed.event,
    getChildren: (element) => (element ? element.children : roots),
    getTreeItem(element) {
      if (element.kind === 'project') {
        const label = element.cwd
          ? path.win32.basename(element.cwd.replace(/\/$/, '')) || element.cwd
          : 'Other sessions';
        const item = new vscode.TreeItem(label, vscode.TreeItemCollapsibleState.Expanded);
        item.id = JSON.stringify(['project', element.cwd]);
        item.description = element.cwd;
        item.tooltip = element.cwd || 'Sessions without a project';
        item.iconPath = new vscode.ThemeIcon('folder');
        return item;
      }
      const { agent, session } = element.row;
      const item = new vscode.TreeItem(
        session.title || session.sessionId,
        element.children.length
          ? vscode.TreeItemCollapsibleState.Collapsed
          : vscode.TreeItemCollapsibleState.None,
      );
      item.id = JSON.stringify(['session', agent, session.sessionId]);
      item.description = agent;
      item.tooltip = [session.title || session.sessionId, agent, session.cwd, session.sessionId]
        .filter(Boolean)
        .join('\n');
      item.iconPath = new vscode.ThemeIcon('comment-discussion');
      item.command = { command: 'gorynychUi.openSession', title: 'Open Session', arguments: [element] };
      return item;
    },
  };
  const view = vscode.window.createTreeView('gorynychUi.sessions', { treeDataProvider: provider });
  async function refresh() {
    if (disposed || !view.visible) return;
    controller?.abort();
    const current = ++generation;
    controller = new AbortController();
    view.message = 'Loading sessions…';
    try {
      const rows = await list(controller.signal);
      if (disposed || current !== generation) return;
      roots = buildTree(rows);
      allowed = new Set(rows);
      loaded = true;
      view.message = roots.length ? undefined : 'No sessions found.';
      changed.fire();
    } catch (error) {
      if (disposed || current !== generation || controller.signal.aborted) return;
      view.message = `Could not load sessions: ${error instanceof Error ? error.message : String(error)}. Refresh to retry.`;
      changed.fire();
    }
  }
  const subscriptions = [
    changed,
    view,
    view.onDidChangeVisibility(({ visible }) => {
      if (visible && !loaded) void refresh();
    }),
    vscode.commands.registerCommand('gorynychUi.refresh', refresh),
    vscode.commands.registerCommand('gorynychUi.openSession', (element) =>
      element?.kind === 'session' && allowed.has(element.row) ? open(element.row) : undefined,
    ),
    {
      dispose() {
        disposed = true;
        ++generation;
        controller?.abort();
      },
    },
  ];
  context.subscriptions.push(...subscriptions);
  if (view.visible) void refresh();
  return view;
}

module.exports = { registerSidebar };
