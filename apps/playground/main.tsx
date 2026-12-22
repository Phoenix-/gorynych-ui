import { smoke } from './smoke';
import { createRoot } from 'react-dom/client';
import { ThreadPreview } from '../../packages/ui/ThreadPreview';
import { fixture } from './fixture';
import 'virtual:playground-styles';

import { createSessionStore, type SessionSnapshot } from '../../packages/session-state/index';
import { project } from '../../packages/ui/project';
import type { SessionNotification } from '@agentclientprotocol/sdk';

declare function acquireVsCodeApi(): { setState(data: unknown): void; postMessage(data: unknown): void };
const root = createRoot(document.getElementById('root')!);
if (!document.querySelector('meta[name="gorynych-session"]')) {
  root.render(<ThreadPreview turns={fixture} />);
} else {
  const api = acquireVsCodeApi();
  const store = createSessionStore();
  let current: {
    sessionId: string;
    agent: string;
    loaded: boolean;
    failure?: string;
    state?: SessionSnapshot;
  };
  window.addEventListener('message', ({ data }) => {
    if (data?.type === 'state') {
      current = data;
      api.setState({ agent: current.agent, sessionId: current.sessionId });
      store.reset(current.sessionId);
      if (current.state) store.restore(current.state);
    } else if (data?.type === 'updates' && current) {
      for (const event of data.updates as SessionNotification[]) {
        if (event.sessionId === current.sessionId) store.apply(event);
      }
    } else return;
    const state = store.get(current.sessionId);
    root.render(
      <ThreadPreview
        turns={state ? project(state) : []}
        agent={current.agent}
        status={current.loaded ? 'Following' : 'Connecting'}
        failure={current.failure}
      />,
    );
  });
  api.postMessage({ type: 'ready' });
  if (document.querySelector('meta[name="gorynych-smoke"]'))
    smoke((data) => api.postMessage({ type: 'smoke', data }));
}
