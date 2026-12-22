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
  activity: string;
  readOnly: boolean;
  pending: boolean;
  blocked?: string;
  ticket?: string;
  recovery?: { id: string; text: string; error: string; uncertain: boolean };
};
type ViewState = {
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
  let turns: ReturnType<typeof project> = [];
  let waiting: { id: string; resolve: () => void; reject: (reason: Error) => void } | undefined;
  function submit(text: string): Promise<void> {
    const { ticket, blocked } = current.composer;
    if (!ticket || blocked || waiting || current.failure || !current.loaded)
      return Promise.reject(new Error(blocked || 'Cannot send right now.'));
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      waiting = { id, resolve, reject };
      api.postMessage({ type: 'submit', text, id, ticket });
    });
  }
  function render() {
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
            {recovery && (
              <div role="alert" className="recovery">
                <strong>
                  {recovery.uncertain
                    ? 'Delivery uncertain. Check the transcript before retrying.'
                    : 'Message not sent'}
                </strong>
                <div>{recovery.error}</div>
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
              send={submit}
            />
          </footer>
        }
      />,
    );
  }
  window.addEventListener('message', ({ data }) => {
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
    smoke((data) => api.postMessage({ type: 'smoke', data }));
}
