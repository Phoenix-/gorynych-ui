import type { SessionNotification } from '@agentclientprotocol/sdk';

type Update = SessionNotification['update'];
type MessageUpdate = Extract<
  Update,
  {
    sessionUpdate:
      | 'user_message_chunk'
      | 'agent_message_chunk'
      | 'agent_thought_chunk'
      | 'session_message'
      | 'session_message_chunk';
  }
>;
type ToolUpdate = Extract<Update, { sessionUpdate: 'tool_call' | 'tool_call_update' }>;

export type SessionBlock =
  | { type: 'message'; update: MessageUpdate }
  | {
      type: 'tool';
      toolCallId: string;
      started: boolean;
      details: Omit<ToolUpdate, 'sessionUpdate'>;
      updateCount: number;
    };
export type SessionSnapshot = {
  sessionId: string;
  blocks: SessionBlock[];
  /** Other session updates in arrival order, including metadata and plans. */
  metadata: Update[];
  /** Notification-level metadata in arrival order. */
  notificationMetadata: NonNullable<SessionNotification['_meta']>[];
};

// ACP notifications are JSON values on the wire. Copy them at the boundary so
// callers cannot mutate the store through their inputs or returned snapshots.
function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function createSessionStore() {
  const sessions = new Map<
    string,
    { snapshot: SessionSnapshot; tools: Map<string, Extract<SessionBlock, { type: 'tool' }>> }
  >();
  return {
    restore(value: SessionSnapshot): void {
      const snapshot = copy(value);
      const tools = new Map<string, Extract<SessionBlock, { type: 'tool' }>>();
      for (const block of snapshot.blocks) if (block.type === 'tool') tools.set(block.toolCallId, block);
      sessions.set(snapshot.sessionId, { snapshot, tools });
    },
    apply(notification: SessionNotification): void {
      const n = copy(notification);
      let state = sessions.get(n.sessionId);
      if (!state) {
        state = {
          snapshot: { sessionId: n.sessionId, blocks: [], metadata: [], notificationMetadata: [] },
          tools: new Map(),
        };
        sessions.set(n.sessionId, state);
      }
      const { snapshot, tools } = state;
      if (n._meta != null) snapshot.notificationMetadata.push(n._meta);
      const u = n.update;
      if (u.sessionUpdate === 'tool_call' || u.sessionUpdate === 'tool_call_update') {
        let block = tools.get(u.toolCallId);
        if (!block || (u.sessionUpdate === 'tool_call' && block.started)) {
          block = {
            type: 'tool',
            toolCallId: u.toolCallId,
            started: false,
            details: { toolCallId: u.toolCallId },
            updateCount: 0,
          };
          snapshot.blocks.push(block);
          tools.set(u.toolCallId, block);
        }
        // If a start arrives after updates, earlier update values take precedence.
        const { sessionUpdate: kind, ...fields } = u;
        const earlyStart = kind === 'tool_call' && !block.started && block.updateCount > 0;
        for (const [key, value] of Object.entries(fields)) {
          if (
            (value != null || key === 'rawInput' || key === 'rawOutput') &&
            (!earlyStart || !Object.hasOwn(block.details, key))
          ) {
            Object.defineProperty(block.details, key, {
              value,
              writable: true,
              enumerable: true,
              configurable: true,
            });
          }
        }
        block.started ||= kind === 'tool_call';
        block.updateCount++;
      } else if (
        u.sessionUpdate === 'user_message_chunk' ||
        u.sessionUpdate === 'agent_message_chunk' ||
        u.sessionUpdate === 'agent_thought_chunk' ||
        u.sessionUpdate === 'session_message' ||
        u.sessionUpdate === 'session_message_chunk'
      ) {
        snapshot.blocks.push({ type: 'message', update: u });
      } else {
        snapshot.metadata.push(u);
      }
    },
    get(sessionId: string): SessionSnapshot | undefined {
      const state = sessions.get(sessionId);
      return state && copy(state.snapshot);
    },
    reset(sessionId: string): void {
      sessions.delete(sessionId);
    },
  };
}
