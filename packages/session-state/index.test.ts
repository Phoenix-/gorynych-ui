import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SessionNotification } from '@agentclientprotocol/sdk';
import { createSessionStore } from './index.ts';

test('isolates sessions and retains interleaved chunks, IDs and metadata', () => {
  const s = createSessionStore();
  const send = (sessionId: string, update: SessionNotification['update']) =>
    s.apply({ sessionId, update });
  send('a', {
    sessionUpdate: 'agent_message_chunk',
    messageId: 'one',
    content: { type: 'text', text: 'a' },
    _meta: { arbitrary: { n: 1 } },
  });
  send('b', { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'b' } });
  send('a', {
    sessionUpdate: 'agent_message_chunk',
    messageId: 'two',
    content: { type: 'text', text: 'c' },
  });
  send('a', { sessionUpdate: 'session_info_update', title: 'Title' });
  const a = s.get('a')!;
  assert.equal(a.blocks.length, 2);
  assert.equal(a.metadata.length, 1);
  assert.match(JSON.stringify(a), /arbitrary/);
  assert.match(JSON.stringify(a), /two/);
  a.blocks.length = 0;
  assert.equal(s.get('a')!.blocks.length, 2);
  s.reset('a');
  assert.equal(s.get('a'), undefined);
  assert.equal(s.get('b')!.blocks.length, 1);
});

test('handles early updates and repeated tool IDs independently per session', () => {
  const s = createSessionStore();
  s.apply({
    sessionId: 'a',
    update: {
      sessionUpdate: 'tool_call_update',
      toolCallId: 't',
      status: 'completed',
      rawOutput: { nested: [1] },
    },
  });
  s.apply({ sessionId: 'b', update: { sessionUpdate: 'tool_call', toolCallId: 't', title: 'other' } });
  s.apply({
    sessionId: 'a',
    update: {
      sessionUpdate: 'tool_call',
      toolCallId: 't',
      title: 'first',
      status: 'pending',
      rawInput: { x: 1 },
    },
  });
  s.apply({ sessionId: 'a', update: { sessionUpdate: 'tool_call', toolCallId: 't', title: 'second' } });
  s.apply({
    sessionId: 'a',
    update: {
      sessionUpdate: 'tool_call_update',
      toolCallId: 't',
      content: [{ type: 'diff', path: '/synthetic', oldText: null, newText: 'x' }],
    },
  });
  const blocks = s.get('a')!.blocks;
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].type, 'tool');
  if (blocks[0].type !== 'tool' || blocks[1].type !== 'tool') throw Error('expected tools');
  assert.equal(blocks[0].details.status, 'completed');
  assert.deepEqual(blocks[0].details.rawOutput, { nested: [1] });
  assert.equal(blocks[1].details.title, 'second');
  assert.equal(blocks[1].updateCount, 2);
  assert.equal(s.get('b')!.blocks.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(s.get('a'))), s.get('a'));
});

test('cumulative tool patches retain only the latest data and respect nulls', () => {
  const s = createSessionStore();
  s.apply({
    sessionId: 's',
    update: { sessionUpdate: 'tool_call_update', toolCallId: 't', status: 'completed', rawOutput: null },
  });
  s.apply({
    sessionId: 's',
    update: {
      sessionUpdate: 'tool_call',
      toolCallId: 't',
      title: 'run',
      status: 'pending',
      rawInput: { arg: 1 },
      rawOutput: 'older',
    },
  });
  for (let i = 1; i <= 200; i++) {
    s.apply({
      sessionId: 's',
      update: {
        sessionUpdate: 'tool_call_update',
        toolCallId: 't',
        title: null,
        status: null,
        content: [{ type: 'content', content: { type: 'text', text: 'x'.repeat(i * 1024) } }],
      },
    });
  }
  const block = s.get('s')!.blocks[0];
  assert.equal(block.type, 'tool');
  if (block.type !== 'tool') throw Error('expected tool');
  assert.equal(block.updateCount, 202);
  assert.equal(block.details.title, 'run');
  assert.equal(block.details.status, 'completed');
  assert.deepEqual(block.details.rawInput, { arg: 1 });
  assert.equal(block.details.rawOutput, null);
  assert.ok(JSON.stringify(s.get('s')).length < 210_000);
  s.reset('s');
  s.apply({
    sessionId: 's',
    update: { sessionUpdate: 'tool_call_update', toolCallId: 't', status: 'pending' },
  });
  const fresh = s.get('s')!.blocks[0];
  assert.equal(fresh.type, 'tool');
  if (fresh.type === 'tool') assert.equal(fresh.updateCount, 1);
});
