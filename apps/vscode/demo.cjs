'use strict';
// Reproducible, offline development scenario. No child process or bridge.
const rows = ['Plan the release', 'Review changes', 'Check dependencies'].map((title, i) => ({
  agent: i === 1 ? 'review' : 'demo',
  session: {
    sessionId: String(i),
    title,
    cwd: '/example/observatory',
    _meta: i ? { 'gorynych/parentSessionId': String(i - 1) } : {},
  },
}));
const sessions = new Map();
async function submit(row, value) {
  const emit = sessions.get(row.session.sessionId);
  if (!emit) throw Error('Demo session is gone');
  emit(value);
}
async function watch(row, signal, emit, createStore) {
  const store = createStore();
  const { sessionId, title } = row.session;
  const text = (sessionUpdate, text) => ({
    sessionId,
    update: { sessionUpdate, content: { type: 'text', text } },
  });
  for (let i = 1; i <= 28; i++) {
    store.apply(text('user_message_chunk', title + ' · ' + i));
    store.apply(text('agent_message_chunk', 'Checked **module ' + i + '**. All tests passed.'));
  }
  store.apply(text('agent_message_chunk', '\n\nInspecting the version file.'));
  store.apply({
    sessionId,
    update: {
      sessionUpdate: 'tool_call',
      kind: 'edit',
      title: 'Edit',
      toolCallId: 'edit',
      status: 'in_progress',
    },
  });
  emit({ type: 'snapshot', state: store.get(sessionId) });
  const send = (notification) => emit({ type: 'update', notification });
  const activity = (state) => emit({ type: 'activity', state, readOnly: false });
  activity('idle');
  sessions.set(sessionId, (value) => {
    activity('running');
    send(text('user_message_chunk', value));
    send(text('agent_message_chunk', 'Demo reply · ' + title));
    activity('idle');
  });
  const timer = setTimeout(() => {
    send({
      sessionId,
      update: {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'edit',
        status: 'completed',
        content: [
          { type: 'diff', path: 'src/version.ts', oldText: '  return 1;', newText: '  return 2;' },
        ],
      },
    });
    send(text('agent_message_chunk', '**Ready for review.**'));
  }, 1500);
  let i = 0;
  const tick = setInterval(() => {
    if (i >= 30) {
      clearInterval(tick);
      return;
    }
    send(text('agent_message_chunk', '\n\nCheck ' + ++i + ' complete.'));
  }, 4000);
  await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }));
  sessions.delete(sessionId);
  clearTimeout(timer);
  clearInterval(tick);
}
module.exports = { rows, watch, submit };
