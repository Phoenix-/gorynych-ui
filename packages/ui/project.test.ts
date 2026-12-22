import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSessionStore } from '../session-state/index.ts';
import { project } from './project.ts';

test('projects interleaved chunks, tool updates and repeated tool IDs without changing prior keys', () => {
  const store = createSessionStore();
  const send = (update: Parameters<typeof store.apply>[0]['update']) =>
    store.apply({ sessionId: 's', update });
  send({ sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'Hello' } });
  send({
    sessionUpdate: 'agent_message_chunk',
    messageId: 'a',
    content: { type: 'text', text: '**Hi' },
  });
  send({ sessionUpdate: 'agent_message_chunk', messageId: 'a', content: { type: 'text', text: '**' } });
  send({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'think' } });
  send({ sessionUpdate: 'tool_call', toolCallId: 't', title: 'Edit', kind: 'edit' });
  const before = project(store.get('s')!);
  send({
    sessionUpdate: 'tool_call_update',
    toolCallId: 't',
    status: 'completed',
    content: [
      { type: 'content', content: { type: 'text', text: 'output' } },
      { type: 'diff', path: '/example', oldText: 'old', newText: 'new' },
    ],
  });
  send({ sessionUpdate: 'tool_call', toolCallId: 't', title: 'Again' });
  send({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Done' } });
  const after = project(store.get('s')!);
  assert.equal(after[0].role, 'user');
  assert.equal(after[1].role, 'agent');
  if (before[1].role !== 'agent' || after[1].role !== 'agent') throw Error('agent expected');
  const blocks = after[1].blocks;
  assert.deepEqual(
    blocks.map((b) => b.type),
    ['text', 'thought', 'tool_call', 'tool_call', 'text'],
  );
  assert.equal(blocks[0].type === 'text' && blocks[0].markdown, '**Hi**');
  const a = before[1].blocks[2],
    b = blocks[2],
    c = blocks[3];
  if (a.type !== 'tool_call' || b.type !== 'tool_call' || c.type !== 'tool_call')
    throw Error('tools expected');
  assert.equal(a.id, b.id);
  assert.notEqual(b.id, c.id);
  assert.equal(b.status, 'completed');
  assert.equal(b.contents?.[0].type, 'text');
  assert.equal(b.contents?.[1].type, 'diff');
});

test('session messages upsert and chunks preserve order and replacement', () => {
  const store = createSessionStore();
  store.apply({
    sessionId: 's',
    update: {
      sessionUpdate: 'session_message_chunk',
      messageId: 'm',
      content: { type: 'text', text: 'old' },
    },
  });
  store.apply({
    sessionId: 's',
    update: {
      sessionUpdate: 'session_message',
      messageId: 'm',
      content: [{ type: 'text', text: 'replacement' }],
    },
  });
  store.apply({
    sessionId: 's',
    update: {
      sessionUpdate: 'session_message_chunk',
      messageId: 'm',
      content: { type: 'text', text: ' plus' },
    },
  });
  const turn = project(store.get('s')!)[0];
  assert.equal(turn.role, 'agent');
  if (turn.role !== 'agent') throw Error('agent expected');
  assert.equal(turn.blocks.length, 1);
  assert.equal(turn.blocks[0].type === 'text' && turn.blocks[0].markdown, 'replacement plus');
});

test('diff prefixes preserve indentation and CRLF lines without a phantom trailing line', () => {
  const store = createSessionStore();
  store.apply({
    sessionId: 's',
    update: {
      sessionUpdate: 'tool_call',
      toolCallId: 't',
      title: 'Edit',
      kind: 'edit',
      content: [
        { type: 'diff', path: '/example.ts', oldText: '  old\r\n\tsecond\r\n', newText: '  new\r\n' },
      ],
    },
  });
  const turn = project(store.get('s')!)[0];
  if (turn.role !== 'agent' || turn.blocks[0].type !== 'tool_call') throw Error('tool expected');
  const tool = turn.blocks[0];
  assert.equal(tool.target, '/example.ts');
  assert.deepEqual(tool.diffStat, { add: 1, del: 2 });
  assert.deepEqual(tool.content, {
    type: 'diff',
    source: { path: '/example.ts', oldText: '  old\r\n\tsecond\r\n', newText: '  new\r\n' },
    lines: [
      { kind: 'del', text: '-  old', oldLine: 1 },
      { kind: 'del', text: '-\tsecond', oldLine: 2 },
      { kind: 'add', text: '+  new', newLine: 1 },
    ],
  });
});
test('unchanged edges are context rather than counted as replacements', () => {
  const store = createSessionStore();
  store.apply({
    sessionId: 's',
    update: {
      sessionUpdate: 'tool_call',
      toolCallId: 't',
      title: 'Edit',
      content: [{ type: 'diff', path: 'x', oldText: 'a\nb\nc', newText: 'a\nX\nY\nc' }],
    },
  });
  const turn = project(store.get('s')!)[0];
  if (turn.role !== 'agent' || turn.blocks[0].type !== 'tool_call') throw Error('tool expected');
  const tool = turn.blocks[0];
  assert.deepEqual(tool.diffStat, { add: 2, del: 1 });
  assert.deepEqual(tool.content?.type === 'diff' && tool.content.lines.map((l) => l.text), [
    ' a',
    '-b',
    '+X',
    '+Y',
    ' c',
  ]);
});
