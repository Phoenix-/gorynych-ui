import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AnyMessage, SessionNotification, Stream } from '@agentclientprotocol/sdk';
import { withClient } from './index.ts';

function fixture(handler: (message: any, send: (message: any) => void) => void) {
  let input!: ReadableStreamDefaultController<AnyMessage>;
  const readable = new ReadableStream<AnyMessage>({
    start(c) {
      input = c;
    },
  });
  const stream: Stream = {
    readable,
    writable: new WritableStream({
      write(message) {
        handler(message, (value) => input.enqueue(value));
      },
    }),
  };
  return { stream, disconnect: () => input.close() };
}
const reply = (id: number, result: unknown) => ({ jsonrpc: '2.0', id, result });
const caps = { loadSession: true, sessionCapabilities: { list: {} } };

test('metadata, interleaved replay and opaque pagination', async () => {
  const updates: SessionNotification[] = [];
  const requests: any[] = [];
  const f = fixture((m, send) => {
    requests.push(m);
    if (m.method === 'initialize')
      send(reply(m.id, { protocolVersion: 1, agentCapabilities: caps, _meta: { marker: 12 } }));
    if (m.method === 'session/list')
      send(
        reply(
          m.id,
          m.params.cursor === undefined
            ? { sessions: [{ sessionId: 'a', cwd: '/a', _meta: { x: 1 } }], nextCursor: 'opaque ?' }
            : { sessions: [{ sessionId: 'b', cwd: '/b' }] },
        ),
      );
    if (m.method === 'session/load') {
      send({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId: m.params.sessionId,
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: 'hello' },
            messageId: 'marker',
          },
          _meta: { key: true },
        },
      });
      send(reply(m.id, {}));
    }
  });
  await withClient(
    f.stream,
    { meta: { hello: false }, onUpdate: (u) => updates.push(u) },
    async (api) => {
      assert.deepEqual(api.init._meta, { marker: 12 });
      assert.equal((await api.list()).length, 2);
      await api.load('a', '/a');
    },
  );
  assert.deepEqual(requests[0].params._meta, { hello: false });
  assert.equal(requests[2].params.cursor, 'opaque ?');
  assert.equal((updates[0].update as any).messageId, 'marker');
  assert.deepEqual(updates[0]._meta, { key: true });
});

test('capabilities are gated independently', async () => {
  for (const capabilities of [{ loadSession: true }, { sessionCapabilities: { list: {} } }]) {
    const f = fixture((m, send) =>
      send(
        reply(
          m.id,
          m.method === 'initialize'
            ? { protocolVersion: 1, agentCapabilities: capabilities }
            : m.method === 'session/list'
              ? { sessions: [] }
              : {},
        ),
      ),
    );
    await withClient(f.stream, { onUpdate() {} }, async (api) => {
      if (capabilities.loadSession) {
        await api.load('s', '/');
        await assert.rejects(api.list(), /support/);
      } else {
        await api.list();
        await assert.rejects(api.load('s', '/'), /support/);
      }
    });
  }
});

test('disconnect rejects an outstanding request', async () => {
  let disconnect!: () => void;
  const f = fixture((m, send) => {
    if (m.method === 'initialize') send(reply(m.id, { protocolVersion: 1, agentCapabilities: caps }));
    else disconnect();
  });
  disconnect = f.disconnect;
  await assert.rejects(
    withClient(f.stream, { onUpdate() {} }, (api) => api.list()),
    /closed/i,
  );
});

test('rejects version mismatch and repeated cursors', async () => {
  for (const version of [2, 1]) {
    const f = fixture((m, send) =>
      send(
        reply(
          m.id,
          m.method === 'initialize'
            ? { protocolVersion: version, agentCapabilities: caps }
            : { sessions: [], nextCursor: 'same' },
        ),
      ),
    );
    await assert.rejects(
      withClient(f.stream, { onUpdate() {} }, (api) => api.list()),
      version === 2 ? /version/ : /cursor/,
    );
  }
});

test('server errors and abort propagate while requests are pending', async () => {
  const failed = fixture((m, send) => {
    if (m.method === 'initialize') send(reply(m.id, { protocolVersion: 1, agentCapabilities: caps }));
    else send({ jsonrpc: '2.0', id: m.id, error: { code: -32603, message: 'synthetic failure' } });
  });
  await assert.rejects(
    withClient(failed.stream, { onUpdate() {} }, (api) => api.load('s', '/')),
    /synthetic failure/,
  );
  const controller = new AbortController();
  const pending = fixture((m, send) => {
    if (m.method === 'initialize') send(reply(m.id, { protocolVersion: 1, agentCapabilities: caps }));
    else controller.abort(new Error('synthetic disconnect'));
  });
  await assert.rejects(
    withClient(pending.stream, { signal: controller.signal, onUpdate() {} }, (api) => api.list()),
    /synthetic disconnect/,
  );
});

test('concurrent loads deliver updates with their session identity', async () => {
  const updates: string[] = [];
  const f = fixture((m, send) => {
    if (m.method === 'initialize') send(reply(m.id, { protocolVersion: 1, agentCapabilities: caps }));
    else {
      send({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId: m.params.sessionId,
          update: { sessionUpdate: 'tool_call_update', toolCallId: 'same', status: 'completed' },
        },
      });
      send(reply(m.id, {}));
    }
  });
  await withClient(f.stream, { onUpdate: (u) => updates.push(u.sessionId) }, async (api) => {
    await Promise.all([api.load('a', '/'), api.load('b', '/')]);
  });
  assert.deepEqual(updates, ['a', 'b']);
});
