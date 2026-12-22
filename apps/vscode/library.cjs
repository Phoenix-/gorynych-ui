'use strict';

function isArchived(row) {
  return row.session._meta?.['gorynych/archived'] === true;
}

function membership(row) {
  return row.session._meta?.['gorynych/attributes']?.['gorynych/group']?.groupId;
}

// Build each hierarchy independently so archiving never hides an active descendant.
function organize(rows, groups, buildTree) {
  const active = [],
    archived = [];
  for (const row of rows) (isArchived(row) ? archived : active).push(row);
  const recent = (a, b) =>
    (Date.parse(b.row.session.updatedAt) || 0) - (Date.parse(a.row.session.updatedAt) || 0);
  const buckets = new Map(
    groups.map((group) => [group.groupId, { kind: 'group', group, children: [] }]),
  );
  const projects = buildTree(active);
  for (const project of projects) {
    project.children = project.children.filter((node) => {
      const group = buckets.get(membership(node.row));
      if (!group) return true;
      group.children.push(node);
      return false;
    });
    project.children.sort(recent);
  }
  for (const bucket of buckets.values()) bucket.children.sort(recent);
  const roots = [...buckets.values(), ...projects.filter((p) => p.children.length)];
  if (archived.length) {
    const children = buildTree(archived);
    for (const project of children) {
      project.archived = true;
      project.children.sort(recent);
    }
    roots.push({ kind: 'archive', count: archived.length, children });
  }
  return roots;
}

function registerLibrary(vscode, context, change, getCatalog, valid, refresh) {
  const { window, commands } = vscode;
  const askName = (value) =>
    window.showInputBox({
      title: value ? 'Rename shared group' : 'New shared group',
      value,
      validateInput: (text) => (text.trim() ? undefined : 'Enter a group name'),
    });
  function command(id, handler) {
    context.subscriptions.push(
      commands.registerCommand('gorynychUi.' + id, async (node) => {
        const catalog = getCatalog();
        if (!catalog?.service) return;
        try {
          const action = await handler(node, catalog);
          if (!action) return;
          if (getCatalog()?.service !== catalog.service)
            throw Error('Service changed. Refresh sessions.');
          await change(node?.row?.agent ?? catalog.agent, catalog.service, action);
          await refresh();
        } catch (error) {
          void window.showErrorMessage(
            'Gorynych: ' +
              String(error?.message || error) +
              ' Refresh to check the current state before retrying.',
          );
        }
      }),
    );
  }
  for (const archived of [true, false]) {
    command(archived ? 'archive' : 'restore', async (node) => {
      if (!valid(node) || !node.row.archive || isArchived(node.row) === archived) return;
      const { sessionId, title } = node.row.session;
      if (archived) {
        const choice = await window.showWarningMessage(
          'Archive “' + (title || sessionId) + '”?',
          {
            modal: true,
            detail:
              'Only this session moves to the shared archive. Running work continues. Child reports to this parent wait until you restore it.',
          },
          'Archive',
        );
        if (choice !== 'Archive') return;
      }
      return { kind: 'archive', sessionId, archived };
    });
  }
  command('moveToGroup', async (node, catalog) => {
    if (!valid(node) || !node.row.groupable || !catalog.grouped || isArchived(node.row)) return;
    const sessionId = node.row.session.sessionId;
    const current = membership(node.row);
    const pick = await window.showQuickPick(
      [
        ...catalog.groups.map((group) => ({
          label: group.name,
          description: current === group.groupId ? 'Current group' : '',
          group,
        })),
        { label: '$(add) New Group…', create: true },
        ...(current ? [{ label: '$(folder) Return to Project', group: null }] : []),
      ],
      { placeHolder: 'Move this session to a shared group' },
    );
    if (!pick) return;
    if (pick.create) {
      const name = await askName();
      if (name?.trim()) return { kind: 'create', name, sessionId };
    } else if (pick.group?.groupId !== current)
      return { kind: 'move', sessionId, group: pick.group };
  });
  command('newGroup', async (_, catalog) => {
    if (!catalog.grouped) return;
    const name = await askName();
    if (name?.trim()) return { kind: 'create', name };
  });
  command('renameGroup', async (node, catalog) => {
    if (!catalog.grouped || !catalog.groups.includes(node?.group)) return;
    const name = await askName(node.group.name);
    if (name?.trim() && name.trim() !== node.group.name)
      return { kind: 'rename', name, group: node.group };
  });
}
module.exports = { organize, registerLibrary, isArchived };
