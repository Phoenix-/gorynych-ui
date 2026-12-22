import { Interaction, type InteractionProps } from '../../packages/ui/Interaction';
import { clearIfUnchanged, draftText, bindDraft } from './draft-adapter';
import { smoke } from './smoke';
import { createRoot } from 'react-dom/client';
import { ThreadPreview } from '../../packages/ui/ThreadPreview';
import { SessionComposer } from '../../packages/ui/SessionComposer';
import { fixture } from './fixture';
import 'virtual:playground-styles';
import './session.css';
import { createSessionStore, type SessionSnapshot } from '../../packages/session-state/index';
import { project } from '../../packages/ui/project';
import type { SessionNotification } from '@agentclientprotocol/sdk';

type ComposerState = {
  images: boolean;
  configOptions: unknown[];
  commands: { name: string; description: string; input?: { hint: string } | null }[];
  activity: string;
  readOnly: boolean;
  pending: boolean;
  blocked?: string;
  ticket?: string;
  recovery?: {
    attachments: { data: string; mimeType: string; name: string }[];
    id: string;
    text: string;
    error: string;
    uncertain: boolean;
  };
};
type ViewState = {
  interactive: boolean;
  steering: boolean;
  requests: InteractionProps['request'][];
  sessionId: string;
  agent: string;
  cwd: string;
  loaded: boolean;
  failure?: string;
  state?: SessionSnapshot;
  composer: ComposerState;
};

const root = createRoot(document.getElementById('root')!);
// Acpira's optional host services have no access to the extension command channel.
window.__acpiraApi = { postMessage() {} };
if (!document.querySelector('meta[name="gorynych-session"]')) {
  root.render(<ThreadPreview turns={fixture} />);
} else {
  const api = acquireVsCodeApi();
  const store = createSessionStore();
  let current: ViewState;
  let queued: string | undefined,
    turn: { id: string; text: string } | undefined,
    notice = '';
  function act(action: 'queue' | 'steer' | 'cancel') {
    notice = '';
    try {
      if (action === 'queue' && queued) queued = undefined;
      else {
        const text = action === 'cancel' ? '' : draftText();
        if (action === 'queue') queued = text;
        else {
          queued = undefined;
          turn = { id: crypto.randomUUID(), text };
          api.postMessage({ type: 'turn', action, ...turn });
        }
      }
    } catch (error) {
      notice = String(error);
    }
    render();
  }
  function dequeue() {
    if (!queued) return;
    const text = queued;
    try {
      if (
        current.failure ||
        current.composer.readOnly ||
        current.composer.recovery ||
        draftText() !== text
      )
        throw Error('Queue cleared. Check your draft.');
      if (!current.composer.ticket || !document.hasFocus()) return;
      queued = undefined;
      void request({ type: 'submit', text }).then(
        () => clearIfUnchanged(text),
        (error) => {
          notice = String(error);
          render();
        },
      );
    } catch (error) {
      queued = undefined;
      notice = String(error);
    }
  }
  window.addEventListener('focus', () => {
    if (current) {
      dequeue();
      render();
    }
  });

  let turns: ReturnType<typeof project> = [];
  let waiting: { id: string; resolve: () => void; reject: (reason: Error) => void } | undefined;
  function request(payload: Record<string, unknown>): Promise<void> {
    const { ticket, blocked } = current.composer;
    if (!ticket || blocked || waiting || current.failure || !current.loaded)
      return Promise.reject(new Error(blocked || 'Cannot send right now.'));
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      waiting = { id, resolve, reject };
      api.postMessage({ ...payload, id, ticket });
    });
  }
  function render() {
    dequeue();
    const { agent, sessionId, cwd, loaded, failure, composer } = current;
    const { activity, readOnly, pending, blocked, recovery } = composer;
    const running = activity === 'running';
    const status = !loaded
      ? 'Connecting'
      : readOnly
        ? 'Read only'
        : activity === 'requires_action'
          ? 'Action needed'
          : running
            ? 'Working'
            : pending
              ? 'Sending'
              : activity === 'idle'
                ? 'Idle'
                : 'Status unknown';
    root.render(
      <ThreadPreview
        turns={turns}
        agent={agent}
        failure={failure}
        loaded={loaded}
        running={running && !failure}
        status={status}
        composer={
          <footer className="session-input">
            <div role="alert" id="draft-warning" />
            {current.requests.map((item) => (
              <Interaction
                key={item.id}
                request={item}
                answer={(result) => api.postMessage({ type: 'answer', id: item.id, result })}
              />
            ))}
            {loaded && !failure && (!readOnly || current.interactive) && (
              <div className="turn-controls">
                <button
                  type="button"
                  aria-pressed={current.interactive}
                  title="Toggle whether this tab receives approval requests and questions. Reconnects the tab."
                  onClick={() => api.postMessage({ type: 'ownership', enabled: !current.interactive })}
                >
                  {current.interactive ? 'Requests on' : 'Requests off'}
                </button>
                {running && !readOnly && (
                  <>
                    <button disabled={!!turn} onClick={() => act('cancel')}>
                      Stop turn
                    </button>
                    {current.steering && (
                      <button disabled={!!turn} onClick={() => act('steer')}>
                        Steer with draft
                      </button>
                    )}
                  </>
                )}
                {(running || queued) && !readOnly && (
                  <button disabled={!!turn} onClick={() => act('queue')}>
                    {queued ? 'Unqueue' : 'Queue draft'}
                  </button>
                )}
                {queued && <span>Queued for idle while focused · editing cancels</span>}
                {notice && (
                  <span role="alert">
                    {notice}{' '}
                    <button
                      onClick={() => {
                        notice = '';
                        render();
                      }}
                    >
                      Dismiss
                    </button>
                  </span>
                )}
              </div>
            )}
            {recovery && (
              <div role="alert" className="recovery">
                <strong>
                  {recovery.uncertain
                    ? 'Delivery uncertain. Check the transcript before retrying.'
                    : 'Message not sent'}
                </strong>
                <div>{recovery.error}</div>
                {recovery.attachments.map((a, i) => (
                  <img
                    key={i}
                    alt={a.name}
                    style={{ maxWidth: '160px', maxHeight: '100px' }}
                    src={'data:' + a.mimeType + ';base64,' + a.data}
                  />
                ))}
                <textarea
                  readOnly
                  aria-label="Previous message"
                  value={recovery.text}
                  onFocus={(e) => e.target.select()}
                />
                <button
                  type="button"
                  onClick={() => api.postMessage({ type: 'dismiss', id: recovery.id })}
                >
                  Dismiss
                </button>
              </div>
            )}
            <SessionComposer
              agent={agent}
              sessionId={sessionId}
              cwd={cwd}
              blocked={failure ? 'Disconnected' : blocked}
              configOptions={composer.configOptions}
              commands={composer.commands}
              setOption={(configId, value) => request({ type: 'configure', configId, value })}
              images={composer.images}
              send={(text, attachments = []) => request({ type: 'submit', text, attachments })}
            />
          </footer>
        }
      />,
    );
  }
  window.addEventListener('message', ({ data }) => {
    if (data?.type === 'requests' && current) {
      current.requests = data.requests;
      render();
      return;
    }
    if (data?.type === 'turnResult' && turn?.id === data.id && turn) {
      if (data.error) notice = data.error;
      else if (turn.text) clearIfUnchanged(turn.text);
      else notice = 'Stop requested';
      turn = undefined;
      render();
      return;
    }
    if (data?.type === 'draftError') {
      document.getElementById('draft-warning')!.textContent = data.error;
      return;
    }
    if (data?.type === 'receipt') {
      if (waiting && data.id === waiting.id) {
        const { reject, resolve } = waiting;
        waiting = undefined;
        if (data.error) reject(new Error(data.error));
        else resolve();
      }
      return;
    }
    if (data?.type === 'composer' && current) {
      current.composer = data.composer;
      render();
      return;
    }
    if (data?.type === 'state') {
      if (!current)
        bindDraft(JSON.stringify([data.agent, data.sessionId]), data.draft, (draft) => {
          api.postMessage({ type: 'draft', draft });
          if (queued && (draft.text !== queued || draft.drafts.length)) {
            queued = undefined;
            render();
          }
        });
      current = data;
      api.setState?.({ agent: current.agent, sessionId: current.sessionId });
      store.reset(current.sessionId);
      if (current.state) store.restore(current.state);
    } else if (data?.type === 'updates' && current) {
      for (const event of data.updates as SessionNotification[])
        if (event.sessionId === current.sessionId) store.apply(event);
    } else return;
    const state = store.get(current.sessionId);
    turns = state ? project(state) : [];
    render();
  });
  api.postMessage({ type: 'ready' });
  if (document.querySelector('meta[name="gorynych-smoke"]'))
    smoke(draftText, (data) => api.postMessage({ type: 'smoke', data }));
}
