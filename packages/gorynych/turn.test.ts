import { test } from 'node:test';
import assert from 'node:assert/strict';
import { control } from './turn.ts';

function bridge(mode: string) {
  const script = `
    const mode = ${JSON.stringify(mode)};
    let cancelled = false, resumed = false;
    require('node:readline').createInterface({input:process.stdin}).on('line', line => {
      const m = JSON.parse(line); let result;
      if (m.method === 'initialize') {
        if (m.params._meta['gorynych/requests'] !== false) process.exit(2);
        result = {protocolVersion:1, agentCapabilities:{sessionCapabilities:{resume:{}}, _meta:{'gorynych/sessionState':1}}, _meta:{steering:{supported:mode !== 'unsupported'}}};
      } else if (m.method === 'session/resume') {
        if (m.params.sessionId !== 'session' || m.params.cwd !== '/') process.exit(3);
        if (resumed && !cancelled) process.exit(4);
        resumed = true;
        result = {_meta:{'gorynych/interactivity':mode === 'readonly' ? 'read-only' : 'full', 'gorynych/steering':mode !== 'sessionUnsupported', 'gorynych/sessionState':{state:mode === 'idle' ? 'idle' : 'running', epoch:'e', revision:1}}};
      } else if (m.method === 'session/cancel') {
        if (mode !== 'cancel' || m.id !== undefined || m.params.sessionId !== 'session') process.exit(5);
        cancelled = true; return;
      } else if (m.method === '_session/steering') {
        if (m.params.sessionId !== 'session' || m.params.prompt[0].text !== 'hello' || m.params._meta.steering.idleBehavior !== 'promptRequired') process.exit(6);
        if (mode === 'disconnect') process.exit(0);
        result = {outcome:mode === 'unconfirmed' ? 'promptRequired' : 'injected'};
      } else process.exit(7);
      process.stdout.write(JSON.stringify({jsonrpc:'2.0', id:m.id, result}) + '\\n');
    });`;
  return { command: process.execPath, args: ['-e', script], agent: 'test' };
}
const session = { sessionId: 'session', cwd: '/' };
const signal = () => new AbortController().signal;
test('sends cancel notification before bridge forwarding barrier', async () => {
  await control(bridge('cancel'), session, 'cancel', '', signal());
});
test('sends advertised steering and requires injected acknowledgement', async () => {
  await control(bridge('ok'), session, 'steer', 'hello', signal());
  for (const mode of ['unconfirmed', 'disconnect'])
    await assert.rejects(control(bridge(mode), session, 'steer', 'hello', signal()));
});
test('refuses unsupported, read-only and inactive sessions', async () => {
  for (const mode of ['unsupported', 'sessionUnsupported', 'readonly', 'idle'])
    await assert.rejects(control(bridge(mode), session, 'steer', 'hello', signal()));
  for (const mode of ['readonly', 'idle'])
    await assert.rejects(control(bridge(mode), session, 'cancel', '', signal()));
  await assert.rejects(control(bridge('ok'), session, 'steer', ' ', signal()));
});
