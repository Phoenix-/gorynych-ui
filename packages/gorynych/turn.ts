import { PROTOCOL_VERSION } from '@agentclientprotocol/sdk';
import type { Bridge } from './observer.ts';
import { scoped } from './scoped.ts';

export async function control(
  bridge: Bridge,
  session: { sessionId: string; cwd: string },
  action: 'cancel' | 'steer',
  text: string,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted();
  if (action === 'steer' && !text.trim()) throw new Error('Empty steering message');
  let dispatched = false;
  try {
    await scoped(bridge, signal, async (conn, request, ready) => {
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
      const steering = init._meta?.steering as { supported?: unknown } | undefined;
      if (action === 'steer' && steering?.supported !== true)
        throw new Error('Steering is not advertised');
      const result = await request(
        conn.agent.request('session/resume', {
          sessionId: session.sessionId,
          cwd: session.cwd,
          mcpServers: [],
        }),
      );
      const state = result._meta?.['gorynych/sessionState'] as Record<string, unknown> | undefined;
      if (result._meta?.['gorynych/interactivity'] !== 'full')
        throw new Error('Session is not writable');
      if (
        !state ||
        state.state !== 'running' ||
        typeof state.epoch !== 'string' ||
        !state.epoch ||
        !Number.isSafeInteger(state.revision) ||
        (state.revision as number) < 0
      )
        throw new Error('Session is not running or activity is unknown');
      if (action === 'steer' && result._meta?.['gorynych/steering'] !== true)
        throw new Error('Session does not support steering');
      ready();
      dispatched = true;
      if (action === 'cancel') {
        await request(conn.agent.notify('session/cancel', { sessionId: session.sessionId }));
        // The stdio bridge reads and forwards messages in order. A subsequent response
        // keeps it alive until the notification has crossed the bridge; it does not
        // acknowledge that the agent stopped the turn.
        await request(
          conn.agent.request('session/resume', {
            sessionId: session.sessionId,
            cwd: session.cwd,
            mcpServers: [],
          }),
        );
      } else {
        const answer = await request(
          conn.agent.request<{ outcome?: unknown }>('_session/steering', {
            sessionId: session.sessionId,
            prompt: [{ type: 'text', text }],
            _meta: { steering: { idleBehavior: 'promptRequired' } },
          }),
        );
        if (answer?.outcome === 'promptRequired') {
          dispatched = false; // The service explicitly confirmed non-delivery.
          throw new Error('Steering was not delivered: the turn ended');
        }
        if (answer?.outcome !== 'injected')
          throw new Error(`Steering was not confirmed: ${String(answer?.outcome ?? 'unknown')}`);
      }
    });
  } catch (cause) {
    if (!dispatched) throw cause;
    const error = new Error(
      `${action === 'steer' ? 'Steering' : 'Cancellation'} outcome unconfirmed. ${cause instanceof Error ? cause.message : String(cause)}`,
      { cause },
    ) as Error & { uncertain: boolean };
    error.uncertain = true;
    throw error;
  }
}
