import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sendPrompt } from './prompt.ts';

function bridge(mode: string) {
  const script = `
    const readline = require('node:readline');
    const mode = ${JSON.stringify(mode)};
    readline.createInterface({input: process.stdin}).on('line', line => {
      const m = JSON.parse(line);
      let result;
      if (m.method === 'initialize') {
        if (m.params._meta['gorynych/requests'] !== false) process.exit(2);
        result = {protocolVersion: 1, agentCapabilities: {sessionCapabilities: {resume: {}}, _meta: {'gorynych/sessionState': 1}}};
      } else if (m.method === 'session/resume') {
        if (m.params._meta || m.params.sessionId !== 'session') process.exit(3);
        result = {_meta: {'gorynych/interactivity': mode === 'readonly' ? 'read-only' : 'full', 'gorynych/sessionState': {state: mode === 'busy' ? 'running' : 'idle', epoch: 'e', revision: 1}}};
      } else if (m.method === 'session/prompt') {
        if (m.params.prompt[0].text !== 'hello') process.exit(4);
        if (mode === 'disconnect') process.exit(0);
        result = {stopReason: 'end_turn'};
      } else process.exit(5);
      process.stdout.write(JSON.stringify({jsonrpc:'2.0', id:m.id, result}) + '\\n');
    });`;
  return { command: process.execPath, args: ['-e', script], agent: 'test' };
}
const session = { sessionId: 'session', cwd: '/' };

test('sends one prompt after scoped resume', async () => {
  await sendPrompt(bridge('ok'), session, 'hello', new AbortController().signal);
});
test('rejects busy and read-only sessions before dispatch', async () => {
  for (const mode of ['busy', 'readonly'])
    await assert.rejects(
      sendPrompt(bridge(mode), session, 'hello', new AbortController().signal),
      (e: any) => !e.uncertain,
    );
});
test('disconnect after dispatch is uncertain', async () => {
  await assert.rejects(
    sendPrompt(bridge('disconnect'), session, 'hello', new AbortController().signal),
    (e: any) => e.uncertain === true,
  );
});
