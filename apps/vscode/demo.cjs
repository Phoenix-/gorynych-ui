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
const settings = new Map();
function options(id) {
  if (!settings.has(id))
    settings.set(
      id,
      ['model', 'thought_level'].map((category, i) => ({
        category,
        id: category,
        name: i ? 'Reasoning' : 'Model',
        type: 'select',
        currentValue: i ? 'High' : 'Atlas',
        options: (i ? ['Low', 'High'] : ['Atlas', 'Nova']).map((value) => ({ value, name: value })),
      })),
    );
  return settings.get(id);
}
function configure(row, id, value) {
  const list = options(row.session.sessionId);
  list.find((c) => c.id === id).currentValue = value;
  return list;
}
function create(agent, cwd) {
  const sessionId = String(rows.length);
  rows.push({ agent, session: { sessionId, title: 'Demo session ' + sessionId, cwd } });
  return { sessionId, configOptions: options(sessionId) };
}
async function submit(row, value) {
  const emit = sessions.get(row.session.sessionId);
  if (!emit) throw Error('Demo session is gone');
  emit(value);
}
async function watch(row, signal, emit, createStore, inquiry) {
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
  store.apply({
    sessionId,
    update: {
      sessionUpdate: 'available_commands_update',
      availableCommands: [{ name: 'review', description: 'Review changes' }],
    },
  });
  emit({
    type: 'snapshot',
    result: { configOptions: options(sessionId) },
    images: true,
    state: store.get(sessionId),
  });
  const send = (notification) => emit({ type: 'update', notification });
  const activity = (state) => emit({ type: 'activity', state, readOnly: false });
  activity('idle');
  if (inquiry && sessionId === '1') {
    void (async () => {
      const reply = await inquiry(
        'session/request_permission',
        {
          sessionId,
          toolCall: { toolCallId: 'offline', title: 'Simulated read' },
          options: [{ name: 'Allow demo', kind: 'allow_once', optionId: 'demo' }],
        },
        signal,
      );
      if (reply.outcome?.optionId !== 'demo') return;
      const form = await inquiry(
        'elicitation/create',
        {
          sessionId,
          mode: 'form',
          message: 'Demo question',
          requestedSchema: {
            type: 'object',
            properties: { word: { type: 'string', title: 'Word' } },
            required: ['word'],
          },
        },
        signal,
      );
      if (form.action === 'accept' && form.content?.word === 'beta')
        send(text('agent_message_chunk', 'Demo interaction accepted'));
    })().catch(() => {});
  }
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
module.exports = { rows, watch, submit, configure, create };
