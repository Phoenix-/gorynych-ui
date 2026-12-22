import { client, PROTOCOL_VERSION } from '@agentclientprotocol/sdk';
import { openTransport } from '../transport/index.ts';
import type { Bridge } from './observer.ts';

export async function sendPrompt(
  bridge: Bridge,
  session: { sessionId: string; cwd: string },
  text: string,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted();
  if (!text.trim()) throw new Error('Empty prompt');
  if (!/^[a-zA-Z0-9_-]+$/.test(bridge.agent)) throw new Error('Invalid agent name');
  const handshake = new AbortController();
  const abort = () => handshake.abort(signal.reason);
  signal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(() => handshake.abort(new Error('ACP handshake timed out')), 30000);
  let transport: Awaited<ReturnType<typeof openTransport>> | undefined;
  let connection: ReturnType<ReturnType<typeof client>['connect']> | undefined;
  let dispatched = false;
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
      if (conn.signal.aborted) fail();
      else conn.signal.addEventListener('abort', fail, { once: true });
      handshake.signal.addEventListener('abort', fail, { once: true });
    });
    const request = <T>(p: Promise<T>) => Promise.race([p, stopped]);
    const init = await request(
      conn.agent.request('initialize', {
        protocolVersion: PROTOCOL_VERSION,
        clientCapabilities: {},
        _meta: { 'gorynych/requests': false },
      }),
    );
    const resume = init.agentCapabilities?.sessionCapabilities?.resume;
    if (
      init.protocolVersion !== PROTOCOL_VERSION ||
      !resume ||
      typeof resume !== 'object' ||
      Array.isArray(resume) ||
      init.agentCapabilities?._meta?.['gorynych/sessionState'] !== 1
    )
      throw new Error('Required resume or session state capability unavailable');
    const result = await request(
      conn.agent.request('session/resume', {
        sessionId: session.sessionId,
        cwd: session.cwd,
        mcpServers: [],
      }),
    );
    const meta = result._meta;
    const state = meta?.['gorynych/sessionState'] as Record<string, unknown> | undefined;
    if (meta?.['gorynych/interactivity'] !== 'full') throw new Error('Session is not writable');
    if (
      !state ||
      state.state !== 'idle' ||
      typeof state.epoch !== 'string' ||
      !state.epoch ||
      !Number.isSafeInteger(state.revision) ||
      (state.revision as number) < 0
    )
      throw new Error('Session activity is busy or unknown');
    clearTimeout(timer);
    handshake.signal.throwIfAborted();
    dispatched = true;
    await request(
      conn.agent.request('session/prompt', {
        sessionId: session.sessionId,
        prompt: [{ type: 'text', text }],
      }),
    );
  } catch (cause) {
    if (!dispatched) throw cause;
    const error = new Error(
      'Prompt outcome uncertain. ' + (cause instanceof Error ? cause.message : String(cause)),
      { cause },
    ) as Error & { uncertain: boolean };
    error.uncertain = true;
    throw error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
    connection?.close();
    await transport?.close();
  }
}
