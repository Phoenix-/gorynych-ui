import { test } from 'node:test';
import assert from 'node:assert/strict';
import { client, type AnyMessage, type Stream } from '@agentclientprotocol/sdk';
import { interactive } from './interaction.ts';

function fixture(handler: (method: string, params: unknown, signal: AbortSignal) => Promise<unknown>) {
  let input!: ReadableStreamDefaultController<AnyMessage>;
  const outputs: any[] = [];
  const waits: Array<() => void> = [];
  const stream: Stream = {
    readable: new ReadableStream({
      start(c) {
        input = c;
      },
    }),
    writable: new WritableStream({
      write(message) {
        outputs.push(message);
        waits.splice(0).forEach((f) => f());
      },
    }),
  };
  const app = client();
  interactive(app, 's', handler);
  const connection = app.connect(stream);
  return {
    send: (value: unknown) => input.enqueue(value as AnyMessage),
    async response(id: number) {
      while (!outputs.some((m) => m.id === id)) await new Promise<void>((r) => waits.push(r));
      return outputs.find((m) => m.id === id);
    },
    close: () => connection.close(),
  };
}
const msg = (id: number, method: string, params: unknown) => ({ jsonrpc: '2.0', id, method, params });

test('forwards both requests and their responses without losing fields', async () => {
  const calls: unknown[] = [];
  const f = fixture(async (method, params) => {
    calls.push([method, params]);
    return method === 'session/request_permission'
      ? { outcome: { outcome: 'selected', optionId: 'yes' } }
      : { action: 'accept', content: { answer: 'ok' } };
  });
  try {
    const permission = { sessionId: 's', toolCall: { toolCallId: 't' }, options: [], extra: 1 };
    const form = {
      sessionId: 's',
      mode: 'form',
      message: 'Question',
      requestedSchema: { type: 'object', properties: {} },
    };
    f.send(msg(1, 'session/request_permission', permission));
    f.send(msg(2, 'elicitation/create', form));
    assert.deepEqual((await f.response(1)).result, {
      outcome: { outcome: 'selected', optionId: 'yes' },
    });
    assert.deepEqual((await f.response(2)).result, { action: 'accept', content: { answer: 'ok' } });
    assert.deepEqual(calls, [
      ['session/request_permission', permission],
      ['elicitation/create', form],
    ]);
  } finally {
    f.close();
  }
});

test('rejects wrong or absent session and unsupported mode', async () => {
  let calls = 0;
  const f = fixture(async () => {
    calls++;
    return {};
  });
  try {
    f.send(msg(1, 'session/request_permission', { sessionId: 'other' }));
    f.send(msg(2, 'elicitation/create', { requestId: 7, mode: 'form' }));
    f.send(msg(3, 'elicitation/create', { sessionId: 's', mode: 'url' }));
    for (const id of [1, 2, 3]) assert.ok((await f.response(id)).error);
    assert.equal(calls, 0);
  } finally {
    f.close();
  }
});

test('cancellation and connection close abort the corresponding request signals', async () => {
  const signals: AbortSignal[] = [];
  let wake!: () => void;
  const entered = new Promise<void>((resolve) => {
    wake = resolve;
  });
  const f = fixture(async (_method, _params, signal) => {
    signals.push(signal);
    if (signals.length === 2) wake();
    return new Promise((resolve) =>
      signal.addEventListener('abort', () => resolve({ outcome: { outcome: 'cancelled' } }), {
        once: true,
      }),
    );
  });
  f.send(msg(1, 'session/request_permission', { sessionId: 's' }));
  f.send(msg(2, 'session/request_permission', { sessionId: 's' }));
  await entered;
  f.send({ jsonrpc: '2.0', method: '$/cancel_request', params: { requestId: 1 } });
  await f.response(1);
  assert.equal(signals[0].aborted, true);
  assert.equal(signals[1].aborted, false);
  f.close();
  assert.equal(signals[1].aborted, true);
});
