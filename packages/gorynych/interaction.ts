import type { client } from '@agentclientprotocol/sdk';

/** Register before connect. The connection must advertise only supported elicitation modes. */
export function interactive(
  app: ReturnType<typeof client>,
  sessionId: string,
  request: (method: string, params: unknown, signal: AbortSignal) => Promise<unknown>,
): void {
  const raw = (value: unknown) => value;
  for (const method of ['session/request_permission', 'elicitation/create']) {
    app.onRequest(method, raw, async ({ params, signal }) => {
      if (
        !params ||
        typeof params !== 'object' ||
        Array.isArray(params) ||
        (params as Record<string, unknown>).sessionId !== sessionId
      )
        throw new Error('Interaction does not belong to this session');
      if (method === 'elicitation/create' && (params as Record<string, unknown>).mode !== 'form')
        throw new Error('Unsupported elicitation mode');
      return request(method, params, signal);
    });
  }
}
