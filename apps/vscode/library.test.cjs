const { test } = require('node:test');
const assert = require('node:assert/strict');
const { registerLibrary } = require('./library.cjs');
function setup() {
  const commands = {},
    edits = [],
    window = { showErrorMessage: assert.fail };
  const group = { groupId: 'g', instanceId: 'i', name: 'Shared' };
  const node = {
    row: {
      agent: 'review',
      groupable: true,
      archive: true,
      session: { sessionId: 's', title: 'Review' },
    },
  };
  const catalog = { agent: 'demo', service: 'service', groups: [group], grouped: true };
  registerLibrary(
    {
      window,
      commands: {
        registerCommand(name, f) {
          commands[name] = f;
          return { dispose() {} };
        },
      },
    },
    { subscriptions: [] },
    async (...args) => edits.push(args),
    () => catalog,
    (n) => n === node,
    async () => {},
  );
  return { edits, group, window, commands, node };
}
test('archive and restore act on the selected session without confirmation', async () => {
  const { window, commands, edits, node } = setup();
  window.showWarningMessage = assert.fail;
  await commands['gorynychUi.archive'](node);
  node.row.session._meta = { 'gorynych/archived': true };
  await commands['gorynychUi.restore'](node);
  assert.deepEqual(edits, [
    ['review', 'service', { kind: 'archive', sessionId: 's', archived: true }],
    ['review', 'service', { kind: 'archive', sessionId: 's', archived: false }],
  ]);
});
test('move and ungroup target the selected adapter while group management targets the catalog', async () => {
  const { window, commands, edits, node, group } = setup();
  window.showQuickPick = async (choices) => choices[0];
  await commands['gorynychUi.moveToGroup'](node);
  assert.deepEqual(edits.pop(), ['review', 'service', { kind: 'move', sessionId: 's', group }]);
  node.row.session._meta = { 'gorynych/attributes': { 'gorynych/group': { groupId: 'g' } } };
  await commands['gorynychUi.moveToGroup'](node);
  assert.equal(edits.length, 0);
  window.showQuickPick = async (choices) => choices.at(-1);
  await commands['gorynychUi.moveToGroup'](node);
  assert.deepEqual(edits.pop(), [
    'review',
    'service',
    { kind: 'move', sessionId: 's', group: null },
  ]);
  window.showInputBox = async () => 'Test';
  await commands['gorynychUi.renameGroup']({ group });
  assert.deepEqual(edits.pop(), ['demo', 'service', { kind: 'rename', name: 'Test', group }]);
  await commands['gorynychUi.newGroup']();
  assert.deepEqual(edits.pop(), ['demo', 'service', { kind: 'create', name: 'Test' }]);
});
