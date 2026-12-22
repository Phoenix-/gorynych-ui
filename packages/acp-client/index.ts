import { client, PROTOCOL_VERSION } from '@agentclientprotocol/sdk';
import type {
  InitializeResponse,
  LoadSessionResponse,
  SessionInfo,
  SessionNotification,
  Stream,
} from '@agentclientprotocol/sdk';

export interface ObserverClient {
  init: InitializeResponse;
  list(cwd?: string, meta?: Record<string, unknown>): Promise<SessionInfo[]>;
  extension<T>(method: `_${string}`, params: Record<string, unknown>): Promise<T>;
  load(sessionId: string, cwd: string): Promise<LoadSessionResponse>;
}

export async function withClient<T>(
  stream: Stream,
  options: {
    meta?: Record<string, unknown>;
    capabilityMeta?: Record<string, unknown>;
    registerRequests?: (app: ReturnType<typeof client>) => void;
    onUpdate: (notification: SessionNotification) => void;
    notifications?: Record<string, (params: unknown) => void>;
    signal?: AbortSignal;
  },
  run: (api: ObserverClient) => Promise<T>,
): Promise<T> {
  if (options.signal?.aborted) throw options.signal.reason;
  let active = true;
  const app = client().onNotification(
    'session/update',
    (value: unknown) => {
      if (
        !value ||
        typeof value !== 'object' ||
        typeof (value as SessionNotification).sessionId !== 'string' ||
        !(value as SessionNotification).update ||
        typeof (value as SessionNotification).update !== 'object'
      )
        throw new Error('Invalid session update');
      return value as SessionNotification;
    },
    ({ params }) => {
      if (active) options.onUpdate(params);
    },
  );
  for (const [method, handler] of Object.entries(options.notifications ?? {})) {
    app.onNotification(
      method,
      (value: unknown) => value,
      ({ params }) => {
        if (active) handler(params);
      },
    );
  }
  options.registerRequests?.(app);
  const connection = app.connect(stream);
  const abort = () => connection.close(options.signal?.reason ?? new Error('Aborted'));
  options.signal?.addEventListener('abort', abort, { once: true });
  if (options.signal?.aborted) abort();
  const stopped = new Promise<never>((_, reject) => {
    const fail = () =>
      reject(options.signal?.aborted ? options.signal.reason : new Error('ACP connection closed'));
    if (connection.signal.aborted) fail();
    else connection.signal.addEventListener('abort', fail, { once: true });
  });
  const request = <R>(promise: Promise<R>): Promise<R> => Promise.race([promise, stopped]);
  try {
    const init = await request(
      connection.agent.request('initialize', {
        protocolVersion: PROTOCOL_VERSION,
        clientCapabilities: {
          ...(options.registerRequests ? { elicitation: { form: {} } } : {}),
          ...(options.capabilityMeta ? { _meta: options.capabilityMeta } : {}),
        },
        ...(options.meta === undefined ? {} : { _meta: options.meta }),
      }),
    );
    if (!init || init.protocolVersion !== PROTOCOL_VERSION)
      throw new Error('Unsupported ACP protocol version');

    const capabilities = init.agentCapabilities;
    if (
      capabilities != null &&
      (typeof capabilities !== 'object' ||
        Array.isArray(capabilities) ||
        (capabilities.loadSession !== undefined && typeof capabilities.loadSession !== 'boolean') ||
        (capabilities.sessionCapabilities != null &&
          (typeof capabilities.sessionCapabilities !== 'object' ||
            Array.isArray(capabilities.sessionCapabilities))) ||
        (capabilities.sessionCapabilities?.list != null &&
          (typeof capabilities.sessionCapabilities.list !== 'object' ||
            Array.isArray(capabilities.sessionCapabilities.list))))
    )
      throw new Error('Invalid agent capabilities');
    const api: ObserverClient = {
      init,
      extension<T>(method: `_${string}`, params: Record<string, unknown>) {
        return request(connection.agent.request<T>(method, params));
      },
      async list(cwd, meta) {
        if (!init.agentCapabilities?.sessionCapabilities?.list)
          throw new Error('Agent does not support session/list');
        const sessions: SessionInfo[] = [];
        const seen = new Set<string>();
        let cursor: string | undefined;
        do {
          const page = await request(
            connection.agent.request('session/list', {
              ...(meta ? { _meta: meta } : {}),
              ...(cwd === undefined ? {} : { cwd }),
              ...(cursor === undefined ? {} : { cursor }),
            }),
          );
          if (
            !page ||
            !Array.isArray(page.sessions) ||
            (page.nextCursor != null && typeof page.nextCursor !== 'string')
          )
            throw new Error('Invalid session/list response');
          if (
            page.sessions.some(
              (item) => !item || typeof item.sessionId !== 'string' || typeof item.cwd !== 'string',
            )
          )
            throw new Error('Invalid session/list item');
          sessions.push(...page.sessions);
          cursor = page.nextCursor ?? undefined;
          if (cursor !== undefined) {
            if (seen.has(cursor)) throw new Error('Repeated session/list cursor');
            seen.add(cursor);
          }
        } while (cursor !== undefined);
        return sessions;
      },
      load(sessionId, cwd) {
        if (init.agentCapabilities?.loadSession !== true)
          return Promise.reject(new Error('Agent does not support session/load'));
        return request(
          connection.agent.request('session/load', { sessionId, cwd, mcpServers: [] }),
        );
      },
    };
    return await request(Promise.resolve().then(() => run(api)));
  } finally {
    active = false;
    options.signal?.removeEventListener('abort', abort);
    connection.close();
  }
}
