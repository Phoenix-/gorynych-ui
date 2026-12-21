import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { observe } from '../../packages/gorynych/observer.ts';

const bridge = {
  command: process.execPath,
  args: [join(import.meta.dirname, 'fixture.ts')],
  agent: 'alpha',
};

test('all offered scopes retain identity even for identical session IDs', async () => {
  const events: any[] = [];
  await observe(bridge, { kind: 'list', all: true }, AbortSignal.timeout(10000), (e) => events.push(e));
  assert.deepEqual(
    events[0].rows.map((r: any) => [r.agent, r.session.sessionId, r.session.title]),
    [
      ['alpha', 'same-id', 'alpha'],
      ['beta', 'same-id', 'beta'],
    ],
  );
});

test('load filters unrelated notifications and creates one snapshot', async () => {
  const events: any[] = [];
  await observe(bridge, { kind: 'show', sessionId: 'same-id' }, AbortSignal.timeout(10000), (e) =>
    events.push(e),
  );
  assert.equal(events.length, 1);
  assert.equal(events[0].state.blocks[0].update.content.text, 'history');
});

test('watch preserves both identical chunks at the replay boundary and stops on abort', async () => {
  const stop = new AbortController();
  const events: any[] = [];
  const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(10000)]);
  const result = observe(
    bridge,
    { kind: 'watch', sessionId: 'same-id', cwd: process.cwd() },
    signal,
    (e) => {
      events.push(e);
      if (events.length === 3) setImmediate(() => stop.abort());
    },
  );
  await result.catch((error) => {
    if (!stop.signal.aborted) throw error;
  });
  assert.deepEqual(
    events.map((e) => e.type),
    ['snapshot', 'update', 'update'],
  );
  assert.equal(events[0].state.blocks.length, 1);
  assert.equal(events[0].state.blocks[0].update.content.text, 'history');
  assert.deepEqual(
    events.slice(1).map((e) => e.notification.update.content.text),
    ['live', 'live'],
  );
});

test('bridge EOF ends watch and a fresh load starts from an empty store', async () => {
  const events: Record<string, unknown>[] = [];
  const request = { sessionId: 'same-id', cwd: process.cwd() };
  await assert.rejects(
    observe(
      { ...bridge, agent: 'disconnect' },
      { ...request, kind: 'watch' },
      AbortSignal.timeout(10000),
      (e) => events.push(e),
    ),
    /closed/i,
  );
  assert.deepEqual(
    events.map((e) => e.type),
    ['snapshot', 'update', 'update'],
  );
  await observe(bridge, { ...request, kind: 'show' }, AbortSignal.timeout(10000), (e) => events.push(e));
  assert.deepEqual(events[3].state, events[0].state);
});

test('discovery rejects an unadvertised starting scope before publishing rows', async () => {
  await assert.rejects(
    observe({ ...bridge, agent: 'alias' }, { kind: 'list', all: true }, AbortSignal.timeout(10000), () =>
      assert.fail('unexpected partial catalog'),
    ),
    /advertised agent/,
  );
});
