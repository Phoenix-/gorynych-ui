// Synthetic stdio bridge for the CLI integration tests. No network or user data.
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';

const [, , command, flag, agent] = process.argv;
assert.equal(command, 'acp');
assert.equal(flag, '--agent');
const id = 'same-id';
const cwd = process.cwd();
const text = (value: string, sessionId = id) => ({
  jsonrpc: '2.0',
  method: 'session/update',
  params: {
    sessionId,
    update: {
      sessionUpdate: 'agent_message_chunk',
      messageId: 'message',
      content: { type: 'text', text: value },
    },
  },
});

for await (const line of createInterface({ input: process.stdin })) {
  const request = JSON.parse(line);
  const reply = (result: unknown) => ({ jsonrpc: '2.0', id: request.id, result });
  const send = (...messages: unknown[]) =>
    process.stdout.write(messages.map((m) => JSON.stringify(m) + '\n').join(''));
  switch (request.method) {
    case 'initialize':
      assert.equal(request.params.protocolVersion, 1);
      assert.equal(request.params._meta['gorynych/requests'], false);
      send(
        reply({
          protocolVersion: 1,
          agentCapabilities: {
            loadSession: true,
            sessionCapabilities: { list: {} },
            _meta: { 'gorynych/sessionState': 1 },
          },
          _meta: {
            'gorynych/serviceId': 'example',
            'gorynych/agents': [{ name: 'alpha' }, { name: 'beta' }],
          },
        }),
      );
      break;
    case 'session/list':
      send(
        reply(
          request.params.cursor
            ? { sessions: [{ sessionId: id, cwd, title: agent }] }
            : { sessions: [], nextCursor: 'opaque' },
        ),
      );
      break;
    case 'session/load':
      assert.equal(request.params.cwd, cwd);
      assert.equal(request.params.sessionId, id);
      assert.deepEqual(request.params.mcpServers, []);
      if (agent === 'activity') {
        const activity = (state: string, revision: number) => ({
          jsonrpc: '2.0',
          method: '_gorynych/session_state',
          params: { sessionId: id, state, epoch: 'one', revision },
        });
        send(
          activity('running', 2),
          reply({
            _meta: {
              'gorynych/sessionState': { state: 'idle', epoch: 'one', revision: 1 },
              'gorynych/interactivity': 'full',
            },
          }),
          activity('idle', 3),
        );
      } else if (agent === 'activitychanges') {
        const activity = (epoch: string, revision: number, state: string) => ({
          jsonrpc: '2.0',
          method: '_gorynych/session_state',
          params: { sessionId: id, state, epoch, revision },
        });
        send(
          reply({
            _meta: {
              'gorynych/sessionState': { state: 'idle', epoch: 'one', revision: 1 },
              'gorynych/interactivity': 'full',
            },
          }),
        );
        send(activity('two', 1, 'requires_action'), activity('one', 20, 'idle'), {
          jsonrpc: '2.0',
          method: 'session/update',
          params: {
            sessionId: id,
            update: {
              sessionUpdate: 'session_info_update',
              _meta: { 'gorynych/interactivity': 'read-only' },
            },
          },
        });
      } else if (agent === 'recovered') {
        send(text('history'), text('live'), text('live'), reply({}), text('after'));
      } else {
        send(text('history'), text('ignore', 'other-session'), reply({}), text('live'), text('live'));
      }
      if (agent === 'disconnect') process.stdout.end(() => process.exit(0));
      break;
    default:
      throw new Error('Unexpected request ' + request.method);
  }
}
