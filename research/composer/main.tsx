import { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Composer } from '@acpira-root/packages/ui/chat/Composer';
import { ShellLayerContext } from '@acpira-root/packages/ui/ui/Popover';
import { appearanceDataAttrs, BASE_APPEARANCE } from '@acpira-root/packages/ui/appearance';
import { registerCssProperties } from '@acpira-root/packages/ui/registerProperties';
import './preview.css';
import { createTransport } from './transport.mjs';

registerCssProperties();
window.__acpiraApi = { postMessage: message => console.log('mock host', message) };
function App() {
  const shell = useRef<HTMLDivElement>(null);
  const [session, setSession] = useState('alpha');
  const [sent, setSent] = useState<unknown[]>([]);
  const [transport] = useState(() => createTransport());
  const [notice, setNotice] = useState('');
  return <div ref={shell} className="acp-shell preview" data-theme="dark" {...appearanceDataAttrs(BASE_APPEARANCE)}>
    <header><strong>Composer mock</strong>{['alpha', 'beta'].map(id => <button key={id} aria-pressed={session === id} onClick={() => setSession(id)}>{id}</button>)}</header>
    <main><pre>Mock transport: {JSON.stringify(sent, null, 2)}</pre><p role="status">{notice}</p></main>
    <ShellLayerContext.Provider value={shell}><Composer running={false} theme="dark" controls={{modes: [], options: []}} cwd="/sample" draftKey={session} resetKey={session} sessionId={session}
      commands={[{name: 'review', description: 'Review a change'}]}
      onSend={(text, attachments) => { transport.send(session, text, attachments); setSent(transport.snapshot()); }}
      onSearchFiles={async query => [{path: 'example.txt', uri: 'file:///sample/example.txt'}].filter(f => f.path.includes(query))}
      onNotice={setNotice} onStop={() => {}} onSetMode={() => {}} onSetConfig={() => {}} onCompact={() => {}} /></ShellLayerContext.Provider>
  </div>;
}
createRoot(document.getElementById('root')!).render(<App />);
