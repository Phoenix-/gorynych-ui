import { client } from '@agentclientprotocol/sdk';
import { openTransport } from '../transport/index.ts';
import type { Bridge } from './observer.ts';

type Connection = ReturnType<ReturnType<typeof client>['connect']>;

export async function scoped<T>(
  bridge: Bridge,
  signal: AbortSignal,
  work: (conn: Connection, request: <R>(p: Promise<R>) => Promise<R>, ready: () => void) => Promise<T>,
): Promise<T> {
  signal.throwIfAborted();
  if (!/^[a-zA-Z0-9_-]+$/.test(bridge.agent)) throw new Error('Invalid agent name');
  const handshake = new AbortController();
  const abort = () => handshake.abort(signal.reason);
  signal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(() => handshake.abort(new Error('ACP handshake timed out')), 30000);
  let transport: Awaited<ReturnType<typeof openTransport>> | undefined;
  let connection: Connection | undefined;
  try {
    if (signal.aborted) abort();
    transport = await openTransport(
      {
        kind: 'stdio',
        command: bridge.command,
        args: [...(bridge.args ?? []), 'acp', '--agent', bridge.agent],
      },
      handshake.signal,
    );
    connection = client()
      .onNotification(
        'session/update',
        (value: unknown) => value,
        () => {},
      )
      .connect(transport.stream);
    const conn = connection;
    const stopped = new Promise<never>((_, reject) => {
      const fail = () =>
        reject(
          signal.aborted
            ? signal.reason
            : handshake.signal.aborted
              ? handshake.signal.reason
              : new Error('ACP connection closed'),
        );
      if (conn.signal.aborted || handshake.signal.aborted) fail();
      else {
        conn.signal.addEventListener('abort', fail, { once: true });
        handshake.signal.addEventListener('abort', fail, { once: true });
      }
    });
    const request = <R>(p: Promise<R>) => Promise.race([p, stopped]);
    return await work(conn, request, () => {
      clearTimeout(timer);
      handshake.signal.throwIfAborted();
    });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
    connection?.close();
    await transport?.close();
  }
}
