import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { randomUUID } from 'node:crypto';
import { openTransport } from './index.ts';

test('stdio exchanges messages and detects EOF', async () => {
  const script = `process.stdin.once('data', d => { process.stdout.write(d); process.exitCode = 0; process.stdin.destroy(); });`;
  const transport = await openTransport({
    kind: 'stdio',
    command: process.execPath,
    args: ['-e', script],
  });
  const reader = transport.stream.readable.getReader();
  const writer = transport.stream.writable.getWriter();
  const message = { jsonrpc: '2.0' as const, method: 'test' };
  await writer.write(message);
  assert.deepEqual((await reader.read()).value, message);
  await transport.closed;
  assert.equal((await reader.read()).done, true);
  await Promise.all([transport.close(), transport.close()]);
});

test('pipe disconnect and abort close the connection', async () => {
  const path =
    process.platform === 'win32'
      ? `\\\\.\\pipe\\transport-test-${randomUUID()}`
      : `/tmp/transport-test-${randomUUID()}.sock`;
  const server = createServer((socket) => {
    socket.end('{"jsonrpc":"2.0","method":"hello"}\n');
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(path, resolve);
  });
  try {
    const transport = await openTransport({ kind: 'pipe', path });
    const reader = transport.stream.readable.getReader();
    assert.deepEqual((await reader.read()).value, { jsonrpc: '2.0', method: 'hello' });
    await transport.closed;
    assert.equal((await reader.read()).done, true);
    await transport.close();
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(openTransport({ kind: 'pipe', path }, controller.signal));
});

test('startup failures reject', async () => {
  await assert.rejects(openTransport({ kind: 'stdio', command: `missing-${randomUUID()}`, args: [] }));
});

test('abort closes an active stdio transport', async () => {
  const controller = new AbortController();
  const transport = await openTransport(
    { kind: 'stdio', command: process.execPath, args: ['-e', 'process.stdin.resume()'] },
    controller.signal,
  );
  controller.abort();
  await transport.closed;
  await transport.close();
});

test('missing pipe rejects', async () => {
  const path =
    process.platform === 'win32'
      ? `\\\\.\\pipe\\missing-${randomUUID()}`
      : `/tmp/missing-${randomUUID()}.sock`;
  await assert.rejects(openTransport({ kind: 'pipe', path }));
});
