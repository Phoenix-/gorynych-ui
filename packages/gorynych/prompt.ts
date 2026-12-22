import { PROTOCOL_VERSION } from '@agentclientprotocol/sdk';
import type { Bridge } from './observer.ts';
import { scoped } from './scoped.ts';

export async function sendPrompt(
  bridge: Bridge,
  session: { sessionId: string; cwd: string },
  text: string,
  signal: AbortSignal,
  attachments: { mimeType: string; data: string }[] = [],
): Promise<void> {
  signal.throwIfAborted();
  if (
    !Array.isArray(attachments) ||
    attachments.length > 8 ||
    attachments.some(
      (a) =>
        !a ||
        !/^image\/(png|jpeg|webp|gif)$/.test(a.mimeType) ||
        typeof a.data !== 'string' ||
        !a.data ||
        a.data.length % 4 !== 0 ||
        !/^[a-zA-Z0-9+/]+=*$/.test(a.data),
    ) ||
    attachments.reduce((n, a) => n + a.data.length, 0) > 8 * 1024 * 1024
  )
    throw Error('Invalid image or attachments larger than 8 MiB encoded');
  if (!text.trim() && !attachments.length) throw new Error('Empty prompt');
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
      if (attachments.length && !init.agentCapabilities?.promptCapabilities?.image)
        throw Error('This agent does not accept images');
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
      ready();
      dispatched = true;
      await request(
        conn.agent.request('session/prompt', {
          sessionId: session.sessionId,
          prompt: [
            ...(text ? [{ type: 'text' as const, text }] : []),
            ...attachments.map(({ mimeType, data }) => ({ type: 'image' as const, mimeType, data })),
          ],
        }),
      );
    });
  } catch (cause) {
    if (!dispatched) throw cause;
    const error = new Error(
      'Prompt outcome uncertain. ' + (cause instanceof Error ? cause.message : String(cause)),
      { cause },
    ) as Error & { uncertain: boolean };
    error.uncertain = true;
    throw error;
  }
}
