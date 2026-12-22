import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSession, setOption } from './config.ts';

function bridge(mode: string) {
  const script = `
    const mode = ${JSON.stringify(mode)};
    const option = {id:'model', name:'Model', category: mode === 'mode' ? 'mode' : 'model', type:'select', currentValue:'a', options:[{group:'g', name:'Group', options:[{name:'B', value:'b'}]}]};
    require('node:readline').createInterface({input:process.stdin}).on('line', line => {
      const m = JSON.parse(line); let result;
      if (m.method === 'initialize') {
        if (m.params._meta['gorynych/requests'] !== false) process.exit(2);
        result = {protocolVersion:1, agentCapabilities:{sessionCapabilities:{resume:{}}, _meta:{'gorynych/sessionState':1}}};
      } else if (m.method === 'session/new') {
        if (m.params.cwd !== '/' || m.params.mcpServers.length) process.exit(3);
        result = {sessionId:mode === 'handoff' ? String(process.pid) : 'new', configOptions:[option]};
      } else if (m.method === 'session/resume') {
        result = {configOptions:[option], _meta:{'gorynych/interactivity':mode === 'readonly' ? 'read-only' : 'full', 'gorynych/sessionState':{state:mode === 'busy' ? 'running' : 'idle', epoch:'e', revision:1}}};
      } else if (m.method === 'session/set_config_option') {
        if (mode !== 'ok' || m.params.sessionId !== 'session' || m.params.configId !== 'model' || m.params.value !== 'b') process.exit(4);
        result = {configOptions:[{...option, currentValue:'b'}]};
      } else process.exit(5);
      process.stdout.write(JSON.stringify({jsonrpc:'2.0', id:m.id, result}) + '\\n');
    });`;
  return { command: process.execPath, args: ['-e', script], agent: 'test' };
}
const signal = () => new AbortController().signal;
const session = { sessionId: 'session', cwd: '/' };
test('creates a session and returns options', async () => {
  const result = await createSession(bridge('ok'), '/', signal());
  assert.equal(result.sessionId, 'new');
  assert.equal(result.configOptions.length, 1);
});
test('awaits handoff while the creating bridge remains alive', async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let entered!: (id: string) => void;
  const callbackEntered = new Promise<string>((resolve) => {
    entered = resolve;
  });
  const creating = createSession(bridge('handoff'), '/', signal(), async (row) => {
    entered(row.sessionId);
    await gate;
    assert.doesNotThrow(() => process.kill(Number(row.sessionId), 0));
  });
  const id = await callbackEntered;
  assert.doesNotThrow(() => process.kill(Number(id), 0));
  release();
  assert.equal((await creating).sessionId, id);
});
test('sets an advertised grouped value and returns updated options', async () => {
  const options = await setOption(bridge('ok'), session, 'model', 'b', signal());
  assert.equal((options[0] as { currentValue: string }).currentValue, 'b');
});
test('refuses busy, read-only, mode and unadvertised values', async () => {
  for (const mode of ['busy', 'readonly', 'mode'])
    await assert.rejects(setOption(bridge(mode), session, 'model', 'b', signal()));
  await assert.rejects(setOption(bridge('ok'), session, 'model', 'missing', signal()));
});
