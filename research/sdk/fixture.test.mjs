import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agent, client, methods } from '@agentclientprotocol/sdk';

test('v1 initialize and paginated session/list', async () => {
  const calls = [];
  const server = agent({ name: 'fixture' })
    .onRequest(methods.agent.initialize, ({ params }) => {
      calls.push(['initialize', params]);
      return { protocolVersion: 1, agentCapabilities: { loadSession: true, sessionCapabilities: { list: {} } } };
    })
    .onRequest(methods.agent.session.list, ({ params }) => {
      calls.push(['list', params]);
      return params.cursor ? { sessions: [{ sessionId: 'child', cwd: '/fixture', _meta: { 'gorynych/parentSessionId': 'parent' } }] } :
        { sessions: [{ sessionId: 'parent', cwd: '/fixture', title: 'Synthetic' }], nextCursor: 'page-2' };
    });
  await client({ name: 'fixture-client' }).connectWith(server, async (ctx) => {
    const init = await ctx.request(methods.agent.initialize, { protocolVersion: 1, clientCapabilities: {}, _meta: { 'gorynych/requests': false } });
    assert.equal(init.protocolVersion, 1);
    assert.ok(init.agentCapabilities.sessionCapabilities.list);
    const first = await ctx.request(methods.agent.session.list, {});
    const second = await ctx.request(methods.agent.session.list, { cursor: first.nextCursor });
    assert.equal(first.sessions[0].sessionId, 'parent');
    assert.equal(second.sessions[0]._meta['gorynych/parentSessionId'], 'parent');
    assert.equal(second.nextCursor, undefined);
  });
  assert.equal(calls[0][1]._meta['gorynych/requests'], false);
  assert.equal(calls[2][1].cursor, 'page-2');
});

// A raw peer lets us exercise version selection before schema validation.
async function initializeV2(result) {
  const { client: v2Client, methods: v2Methods } = await import('@agentclientprotocol/sdk/experimental/v2');
  let input;
  const stream = {
    readable: new ReadableStream({ start(controller) { input = controller; } }),
    writable: new WritableStream({ write(message) {
      assert.equal(message.method, 'initialize');
      assert.equal(message.params.protocolVersion, 2);
      input.enqueue({ jsonrpc: '2.0', id: message.id, result });
    } }),
  };
  let reply;
  await v2Client({ name: 'fixture-client' }).connectWith(stream, async (ctx) => {
    reply = await ctx.request(v2Methods.agent.initialize, {
      protocolVersion: 2, info: { name: 'fixture-client', version: '1' }, capabilities: {},
    });
  });
  return reply;
}

test('experimental v2 accepts a valid v2 reply', async () => {
  const reply = await initializeV2({ protocolVersion: 2, info: { name: 'fixture', version: '1' }, capabilities: {} });
  assert.equal(reply.protocolVersion, 2);
});

test('missing info cannot distinguish a successful v1 selection from malformed v2', async () => {
  const selectedV1 = {
    protocolVersion: 1,
    agentInfo: { name: 'fixture', version: '1' },
    agentCapabilities: { loadSession: true, sessionCapabilities: { list: {} } },
  };
  for (const result of [selectedV1, { protocolVersion: 2, capabilities: {} }]) {
    await assert.rejects(initializeV2(result), (error) =>
      error.name === 'ZodError' && error.issues.some((issue) => issue.path.join('.') === 'info'));
  }
});
