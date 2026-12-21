import type { SessionNotification } from '@agentclientprotocol/sdk';
import { withClient, type ObserverClient } from '../acp-client/index.ts';
import { openTransport } from '../transport/index.ts';
import { createSessionStore } from '../session-state/index.ts';

export interface Bridge {
  command: string;
  args?: string[];
  agent: string;
}

export type Request =
  | { kind: 'list'; all: boolean; cwd?: string }
  | { kind: 'show' | 'watch'; sessionId: string; cwd?: string };

type Emit = (event: Record<string, unknown>) => void;

async function connect<T>(
  bridge: Bridge,
  signal: AbortSignal,
  onUpdate: (event: SessionNotification) => void,
  run: (api: ObserverClient) => Promise<T>,
) {
  const { agent, command, args = [] } = bridge;
  if (!/^[a-zA-Z0-9_-]+$/.test(agent)) throw new Error('Invalid agent name');
  const transport = await openTransport(
    { kind: 'stdio', command, args: [...args, 'acp', '--agent', agent] },
    signal,
  );
  try {
    return await withClient(
      transport.stream,
      {
        signal,
        onUpdate,
        meta: { 'gorynych/requests': false },
      },
      run,
    );
  } finally {
    await transport.close();
  }
}

function offered(api: ObserverClient) {
  const agents = api.init._meta?.['gorynych/agents'];
  if (
    !Array.isArray(agents) ||
    !agents.length ||
    agents.some((a) => typeof a?.name !== 'string' || !a.name)
  ) {
    throw new Error('Cannot discover offered agents on this endpoint');
  }
  return new Set<string>(agents.map((a) => a.name));
}

export async function observe(bridge: Bridge, request: Request, signal: AbortSignal, emit: Emit) {
  if (request.kind === 'list') {
    // Collect complete scopes before printing so failures never look like an empty or complete list.
    const catalog = await connect(
      bridge,
      signal,
      () => {},
      async (api) => ({
        scopes: request.all ? offered(api) : new Set([bridge.agent]),
        service: api.init._meta?.['gorynych/serviceId'],
        sessions: await api.list(request.cwd),
      }),
    );
    if (!catalog.scopes.has(bridge.agent)) throw new Error('Choose an advertised agent for --all');
    const rows = catalog.sessions.map((session) => ({ agent: bridge.agent, session }));
    catalog.scopes.delete(bridge.agent);
    for (const agent of catalog.scopes) {
      const sessions = await connect(
        { ...bridge, agent },
        signal,
        () => {},
        async (api) => {
          if (catalog.service && api.init._meta?.['gorynych/serviceId'] !== catalog.service)
            throw new Error('Service changed during discovery');
          return api.list(request.cwd);
        },
      );
      for (const session of sessions) rows.push({ agent, session });
    }
    emit({ type: 'catalog', rows });
    return;
  }

  const store = createSessionStore();
  const { sessionId } = request;
  let live = false;
  await connect(
    bridge,
    signal,
    (notification) => {
      if (notification.sessionId !== sessionId) return;
      if (live) emit({ type: 'update', agent: bridge.agent, notification });
      else store.apply(notification);
    },
    async (api) => {
      const cwd = request.cwd ?? (await api.list()).find((item) => item.sessionId === sessionId)?.cwd;
      if (!cwd)
        throw new Error('Session missing from this agent catalog. Check the agent and session ID.');
      const result = await api.load(sessionId, cwd);
      emit({
        type: 'snapshot',
        agent: bridge.agent,
        sessionId,
        result,
        state: store.get(sessionId) ?? null,
      });
      if (request.kind === 'watch') {
        live = true;
        // withClient ends the callback race on disconnect. Never synthesize continuity.
        await new Promise<never>(() => {});
      }
    },
  );
}
