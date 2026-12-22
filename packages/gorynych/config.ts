import { PROTOCOL_VERSION } from '@agentclientprotocol/sdk';
import type { Bridge } from './observer.ts';
import { scoped } from './scoped.ts';

export async function createSession(
  bridge: Bridge,
  cwd: string,
  signal: AbortSignal,
  onCreated?: (row: { sessionId: string; configOptions: unknown[] }) => Promise<void>,
): Promise<{ sessionId: string; configOptions: unknown[] }> {
  return scoped(bridge, signal, async (conn, request, ready) => {
    const init = await request(
      conn.agent.request('initialize', {
        protocolVersion: PROTOCOL_VERSION,
        clientCapabilities: {},
        _meta: { 'gorynych/requests': false },
      }),
    );
    if (init.protocolVersion !== PROTOCOL_VERSION) throw new Error('Unsupported ACP protocol version');
    ready();
    const result = await request(conn.agent.request('session/new', { cwd, mcpServers: [] }));
    if (!result.sessionId) throw new Error('Missing session ID');
    const row = { sessionId: result.sessionId, configOptions: result.configOptions ?? [] };
    await onCreated?.(row);
    return row;
  });
}

export async function setOption(
  bridge: Bridge,
  session: { sessionId: string; cwd: string },
  configId: string,
  value: string,
  signal: AbortSignal,
): Promise<unknown[]> {
  return scoped(bridge, signal, async (conn, request, ready) => {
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
    const state = result._meta?.['gorynych/sessionState'] as Record<string, unknown> | undefined;
    if (result._meta?.['gorynych/interactivity'] !== 'full') throw new Error('Session is not writable');
    if (
      !state ||
      state.state !== 'idle' ||
      typeof state.epoch !== 'string' ||
      !state.epoch ||
      !Number.isSafeInteger(state.revision) ||
      (state.revision as number) < 0
    )
      throw new Error('Session activity is busy or unknown');
    const option = result.configOptions?.find((o) => o.id === configId);
    if (
      !option ||
      option.type !== 'select' ||
      !['model', 'model_config', 'thought_level'].includes(option.category ?? '')
    )
      throw new Error('Config option is not an advertised model selector');
    const values = option.options.flatMap((o) => ('options' in o ? o.options : [o]));
    if (!values.some((o) => o.value === value)) throw new Error('Config value is not advertised');
    ready();
    const answer = await request(
      conn.agent.request('session/set_config_option', { sessionId: session.sessionId, configId, value }),
    );
    if (!Array.isArray(answer.configOptions)) throw new Error('Missing configOptions response');
    return answer.configOptions;
  });
}
