import type { ObserverClient } from '../acp-client/index.ts';
import { connect, offered, type Bridge } from './observer.ts';
import { randomUUID } from 'node:crypto';

const optIn = { 'gorynych/serviceGroups': true };
type Group = { groupId: string; instanceId: string; name: string };
type Activity = { state: string; epoch: string; revision: number };
type Change =
  | { kind: 'archive'; sessionId: string; archived: boolean }
  | { kind: 'move'; sessionId: string; group: Group | null }
  | { kind: 'create'; name: string; sessionId?: string }
  | { kind: 'rename'; group: Group; name: string };
const flags = (api: ObserverClient) => api.init.agentCapabilities?._meta ?? {};
const supportsGroups = (api: ObserverClient) =>
  flags(api)['gorynych/serviceGroups'] === true && flags(api)['gorynych/groups'] === true;
async function groups(api: ObserverClient) {
  const result = await api.extension<{ groups: Group[] }>('_gorynych/groups/list', {});
  if (
    !Array.isArray(result?.groups) ||
    result.groups.some(
      (g) => ![g?.groupId, g?.name, g?.instanceId].every((v) => typeof v === 'string' && v),
    )
  )
    throw Error('Invalid group catalog');
  return result.groups;
}
export async function changeLibrary(
  bridge: Bridge,
  service: string,
  change: Change,
  signal: AbortSignal,
) {
  return connect(
    bridge,
    signal,
    () => {},
    async (api) => {
      if (!service || api.init._meta?.['gorynych/serviceId'] !== service)
        throw Error('Service changed. Refresh sessions.');
      if (change.kind === 'archive') {
        if (flags(api)['gorynych/archive'] !== true) throw Error('Archive unavailable');
        await api.extension('_gorynych/archive', {
          sessionId: change.sessionId,
          archived: change.archived,
        });
        return;
      }
      if (!supportsGroups(api)) throw Error('Groups unavailable');
      if (
        change.kind !== 'rename' &&
        change.sessionId &&
        flags(api)['gorynych/sessionAttributes'] !== true
      )
        throw Error('Session grouping unavailable');
      const target = change.kind === 'create' ? null : change.group;
      if (
        target &&
        !(await groups(api)).some(
          (g) => g.groupId === target.groupId && g.instanceId === target.instanceId,
        )
      )
        throw Error('Group changed. Refresh sessions.');
      const groupId = change.kind === 'create' ? randomUUID() : target?.groupId;
      if (change.kind !== 'move') {
        if (!change.name.trim()) throw Error('Group name required');
        await api.extension('_gorynych/groups/set', { groupId, name: change.name.trim() });
        if (change.kind === 'rename') return;
      }
      if (change.sessionId)
        await api.extension('_gorynych/session_attributes/patch', {
          sessionId: change.sessionId,
          patch: { 'gorynych/group': groupId ? { groupId } : null },
        });
    },
    undefined,
    undefined,
    optIn,
  );
}

function activity(value: unknown): Activity | undefined {
  const v = value as Activity;
  if (
    typeof v?.epoch === 'string' &&
    v.epoch &&
    Number.isSafeInteger(v.revision) &&
    v.revision >= 0 &&
    ['running', 'requires_action', 'idle'].includes(v.state)
  )
    return v;
}

// One passive connection per offered adapter while the tree is visible. No load or resume.
export async function watchLibrary(
  bridge: Bridge,
  signal: AbortSignal,
  emit: (event: Record<string, unknown>) => void,
) {
  const lifetime = new AbortController();
  const stop = AbortSignal.any([signal, lifetime.signal]);
  const pipes = new Map<string, ObserverClient>();
  const states = new Map<string, Activity>();
  let ready = false,
    dirty = false,
    busy = false;
  const retired = new Map<string, Set<string>>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let fail!: (error: unknown) => void;
  const failure = new Promise<never>((_, reject) => {
    fail = reject;
  });
  let deadline = setTimeout(() => fail(Error('Catalog timed out')), 120000);
  const key = (agent: string, id: string) => JSON.stringify([agent, id]);
  function invalidate() {
    dirty = true;
    if (!ready || busy || timer || stop.aborted) return;
    timer = setTimeout(() => {
      timer = undefined;
      void read().catch(fail);
    }, 500);
  }
  function notifications(agent: string) {
    return {
      '_gorynych/groups_changed': invalidate,
      '_gorynych/sessions_changed': invalidate,
      '_gorynych/session_state': (value: unknown) => {
        const id = (value as { sessionId?: unknown })?.sessionId;
        const next = activity(value);
        if (stop.aborted || typeof id !== 'string' || !next) return;
        const k = key(agent, id),
          previous = states.get(k);
        if (previous?.epoch === next.epoch && previous.revision >= next.revision) return;
        if (retired.get(agent)?.has(next.epoch)) return;
        if (previous && previous.epoch !== next.epoch) {
          if (!retired.has(agent)) retired.set(agent, new Set());
          retired.get(agent)!.add(previous.epoch);
          invalidate();
        }
        states.set(k, next);
        if (ready) emit({ type: 'activity', agent, id, state: next.state });
      },
    };
  }
  let superseded = false;
  function reconcile() {
    // A list started before the confirmed edit could undo it until the next pass.
    if (busy) superseded = true;
    invalidate();
  }
  async function read() {
    superseded = false;
    busy = true;
    dirty = false;
    clearTimeout(deadline);
    deadline = setTimeout(() => fail(Error('Catalog timed out')), 120000);
    const primary = pipes.get(bridge.agent)!;
    const service = primary.init._meta?.['gorynych/serviceId'];
    const grouped = !!service && supportsGroups(primary);
    const catalog = grouped ? await groups(primary) : [];
    const entries = await Promise.all(
      [...pipes].map(async ([agent, api]) => {
        const caps = flags(api),
          archive = !!service && caps['gorynych/archive'] === true;
        const sessions = await api.list(
          undefined,
          archive ? { 'gorynych/includeArchived': true } : undefined,
        );
        return sessions.map((session) => ({
          agent,
          session,
          service,
          archive,
          groupable: grouped && supportsGroups(api) && caps['gorynych/sessionAttributes'] === true,
          sharedRequests: caps['gorynych/sharedRequests'] === 1,
          subscribed: caps['gorynych/sessionState'] === 1,
        }));
      }),
    );
    if (stop.aborted) return;
    if (superseded) {
      busy = false;
      clearTimeout(deadline);
      invalidate();
      return;
    }
    const rows = entries.flat();
    const seen = new Set<string>();
    for (const row of rows) {
      const k = key(row.agent, row.session.sessionId);
      seen.add(k);
      const snapshot = activity(row.session._meta?.['gorynych/sessionState']),
        latest = states.get(k);
      if (
        snapshot &&
        !retired.get(row.agent)?.has(snapshot.epoch) &&
        (!latest || latest.epoch !== snapshot.epoch || latest.revision < snapshot.revision)
      )
        states.set(k, snapshot);
      row.session._meta = { ...row.session._meta, 'gorynych/sessionState': states.get(k) };
    }
    for (const k of states.keys()) if (!seen.has(k)) states.delete(k);
    ready = true;
    busy = false;
    clearTimeout(deadline);
    emit({ type: 'catalog', rows, groups: catalog, grouped, service, agent: bridge.agent, reconcile });
    if (dirty) invalidate();
  }
  async function attach(agent: string) {
    return connect(
      { ...bridge, agent },
      stop,
      () => {},
      async (api) => {
        if (
          agent !== bridge.agent &&
          api.init._meta?.['gorynych/serviceId'] !==
            pipes.get(bridge.agent)?.init._meta?.['gorynych/serviceId']
        )
          throw Error('Service changed during discovery');
        pipes.set(agent, api);
        if (agent === bridge.agent) {
          const scopes = offered(api);
          if (!scopes.delete(agent)) throw Error('Choose an advertised agent');
          for (const other of scopes) void attach(other).catch(fail);
          expected = scopes.size + 1;
        }
        if (pipes.size === expected) await read();
        return new Promise<never>(() => {});
      },
      notifications(agent),
      undefined,
      optIn,
    );
  }
  let expected = 0;
  try {
    await Promise.race([attach(bridge.agent), failure]);
  } finally {
    lifetime.abort();
    clearTimeout(deadline);
    clearTimeout(timer);
  }
}
