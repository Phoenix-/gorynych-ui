'use strict';

// One subscription per editor. Only the extension host owns the bridge.
function editors(context, createPanel, watch, createStore) {
  const tabs = new Map();
  context.subscriptions.push({
    dispose() {
      for (const { panel } of [...tabs.values()]) panel.dispose();
    },
  });
  return function open(row, column) {
    const { agent, session } = row;
    const id = session.sessionId;
    const key = JSON.stringify([agent, id]);
    const existing = tabs.get(key);
    if (existing) {
      existing.panel.reveal(existing.panel.viewColumn);
      return existing.panel;
    }

    const panel = createPanel(session.title || id, column);
    const stop = new AbortController();
    const store = createStore();
    const entry = { panel };
    tabs.set(key, entry);
    let ready = false,
      loaded = false,
      failure,
      timer;
    let pending = [];
    function send(data) {
      if (!ready || !tabs.has(key)) return;
      void Promise.resolve(panel.webview.postMessage(data)).catch(() => {
        /* panel disposed during delivery */
      });
    }
    function sync() {
      if (!ready || !tabs.has(key)) return;
      pending = [];
      send({ type: 'state', agent, sessionId: id, loaded, state: store.get(id), failure });
    }
    panel.onDidDispose(() => {
      tabs.delete(key);
      clearTimeout(timer);
      clearTimeout(deadline);
      stop.abort();
    });
    panel.webview.onDidReceiveMessage((message) => {
      if (message?.type !== 'ready') return;
      ready = true;
      sync();
    });
    let visible = panel.visible;
    panel.onDidChangeViewState(() => {
      const shown = !visible && panel.visible;
      visible = panel.visible;
      if (shown) sync();
    });
    const deadline = setTimeout(() => {
      failure = 'Session replay timed out. Close and reopen to retry.';
      sync();
      stop.abort();
    }, 120000);
    void (async () => {
      try {
        await watch(row, stop.signal, (event) => {
          if (stop.signal.aborted) return;
          if (event.type === 'snapshot') {
            clearTimeout(deadline);
            if (event.state) store.restore(event.state);
            loaded = true;
            sync();
          } else if (event.type === 'update' && event.notification.sessionId === id) {
            store.apply(event.notification);
            if (!ready || !panel.visible) return;
            pending.push(event.notification);
            timer ??= setTimeout(() => {
              timer = undefined;
              if (pending.length && panel.visible) send({ type: 'updates', updates: pending });
              pending = [];
            }, 50);
          }
        });
        if (!stop.signal.aborted) throw new Error('Bridge stopped');
      } catch (error) {
        if (!stop.signal.aborted) {
          failure = String(error.message || error);
          sync();
        }
      } finally {
        clearTimeout(deadline);
      }
    })();
    return panel;
  };
}
module.exports = { editors };
