import type { SessionNotification } from '@agentclientprotocol/sdk';
import { withClient, type ObserverClient } from '../acp-client/index.ts';
import { openTransport } from '../transport/index.ts';
import { createSessionStore } from '../session-state/index.ts';

import { interactive } from './interaction.ts';
type Inquiry = (method: string, params: unknown, signal: AbortSignal) => Promise<unknown>;
export interface Bridge {
  command: string;
  args?: string[];
  agent: string;
}

export type Request =
  | { kind: 'list'; all: boolean; cwd?: string; includeArchived?: boolean }
  | {
      kind: 'show' | 'watch';
      sessionId: string;
      cwd?: string;
      activity?: boolean;
      inquiry?: Inquiry;
    };

type Emit = (event: Record<string, unknown>) => void;

export async function connect<T>(
  bridge: Bridge,
  signal: AbortSignal,
  onUpdate: (event: SessionNotification) => void,
  run: (api: ObserverClient) => Promise<T>,
  notifications?: Record<string, (params: unknown) => void>,
  owner?: { id: string; inquiry: Inquiry },
  capabilityMeta?: Record<string, unknown>,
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
        capabilityMeta,
        notifications,
        meta: owner ? {} : { 'gorynych/requests': false },
        registerRequests: owner ? (app) => interactive(app, owner.id, owner.inquiry) : undefined,
      },
      run,
    );
  } finally {
    await transport.close();
  }
}

export function offered(api: ObserverClient) {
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

export async function discoverAgents(bridge: Bridge, signal: AbortSignal) {
  return connect(
    bridge,
    signal,
    () => {},
    async (api) => [...offered(api)],
  );
}

export async function observe(bridge: Bridge, request: Request, signal: AbortSignal, emit: Emit) {
  if (request.kind === 'list') {
    const list = (api: ObserverClient) =>
      api.list(
        request.cwd,
        request.includeArchived && api.init.agentCapabilities?._meta?.['gorynych/archive'] === true
          ? { 'gorynych/includeArchived': true }
          : undefined,
      );
    // Collect complete scopes before printing so failures never look like an empty or complete list.
    const catalog = await connect(
      bridge,
      signal,
      () => {},
      async (api) => ({
        sharedRequests: api.init.agentCapabilities?._meta?.['gorynych/sharedRequests'] === 1,
        scopes: request.all ? offered(api) : new Set([bridge.agent]),
        service: api.init._meta?.['gorynych/serviceId'],
        sessions: await list(api),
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
          return list(api);
        },
      );
      for (const session of sessions) rows.push({ agent, session });
    }
    emit({ type: 'catalog', rows, ...(catalog.sharedRequests ? { sharedRequests: true } : {}) });
    return;
  }

  const store = createSessionStore();
  const { sessionId } = request;
  let live = false;
  const activityEnabled = request.kind === 'watch' && request.activity === true;
  let state: 'running' | 'idle' | 'requires_action' | 'unknown' = 'unknown';
  let readOnly = true;
  let epoch: string | undefined;
  let revision = -1;
  const retired = new Set<string>();
  let infoChanged = false;
  let supported: boolean | undefined;
  const publish = () => {
    if (live && activityEnabled) emit({ type: 'activity', state, readOnly });
  };
  const interactivity = (meta: unknown) => {
    if (!meta || typeof meta !== 'object') return true;
    return (meta as Record<string, unknown>)['gorynych/interactivity'] !== 'full';
  };
  const applyState = (value: unknown, fromLoad: boolean) => {
    if (supported === false) return;
    if (!value || typeof value !== 'object') {
      state = 'unknown';
      publish();
      return;
    }
    const v = value as Record<string, unknown>;
    if (
      typeof v.epoch !== 'string' ||
      !v.epoch ||
      !Number.isSafeInteger(v.revision) ||
      (v.revision as number) < 0
    ) {
      state = 'unknown';
      publish();
      return;
    }
    if (retired.has(v.epoch)) return;
    if (epoch && epoch !== v.epoch) {
      if (fromLoad) return;
      retired.add(epoch);
      revision = -1;
    }
    if (epoch === v.epoch && (v.revision as number) <= revision) return;
    epoch = v.epoch;
    revision = v.revision as number;
    state =
      v.state === 'idle'
        ? 'idle'
        : v.state === 'running' || v.state === 'requires_action'
          ? v.state
          : 'unknown';
    publish();
  };
  await connect(
    bridge,
    signal,
    (notification) => {
      if (notification.sessionId !== sessionId) return;
      const update = notification.update as {
        sessionUpdate?: string;
        _meta?: Record<string, unknown>;
      };
      if (
        activityEnabled &&
        update.sessionUpdate === 'session_info_update' &&
        update._meta &&
        'gorynych/interactivity' in update._meta
      ) {
        infoChanged = true;
        readOnly = interactivity(update._meta);
        publish();
      }
      if (live) emit({ type: 'update', agent: bridge.agent, notification });
      else store.apply(notification);
    },
    async (api) => {
      supported = api.init.agentCapabilities?._meta?.['gorynych/sessionState'] === 1;
      const cwd =
        request.cwd ?? (await api.list()).find((item) => item.sessionId === sessionId)?.cwd;
      if (!cwd)
        throw new Error('Session missing from this agent catalog. Check the agent and session ID.');
      const result = await api.load(sessionId, cwd);
      if (activityEnabled) {
        if (!infoChanged) readOnly = interactivity(result._meta);
        if (supported) {
          if (result._meta?.['gorynych/sessionState'] !== undefined || epoch === undefined)
            applyState(result._meta?.['gorynych/sessionState'], true);
        } else state = 'unknown';
      }
      emit({
        type: 'snapshot',
        agent: bridge.agent,
        sessionId,
        result,
        steering:
          (api.init._meta?.steering as { supported?: boolean } | undefined)?.supported === true &&
          result._meta?.['gorynych/steering'] === true,
        images: api.init.agentCapabilities?.promptCapabilities?.image === true,
        state: store.get(sessionId) ?? null,
      });
      if (request.kind === 'watch') {
        live = true;
        publish();
        // withClient ends the callback race on disconnect. Never synthesize continuity.
        await new Promise<never>(() => {});
      }
    },
    activityEnabled
      ? {
          '_gorynych/session_state': (value) => {
            if (
              value &&
              typeof value === 'object' &&
              (value as Record<string, unknown>).sessionId === sessionId
            )
              applyState(value, false);
          },
        }
      : undefined,
    request.kind === 'watch' && request.inquiry
      ? { id: sessionId, inquiry: request.inquiry }
      : undefined,
  );
}
