'use strict';

// One subscription per editor. Only the extension host owns the bridge.
function editors(context, createPanel, watch, createStore) {
  const tabs = new Map();
  context.subscriptions.push({
    dispose() {
      for (const { panel } of [...tabs.values()]) panel.dispose();
    },
  });
  function open(row, column, restored) {
    const { agent, session } = row;
    const id = session.sessionId;
    const key = JSON.stringify([agent, id]);
    const existing = tabs.get(key);
    if (existing) {
      restored?.dispose();
      existing.panel.reveal(existing.panel.viewColumn);
      return existing.panel;
    }

    const panel = createPanel(session.title || id, column, restored);
    let stop;
    let deadline,
      retry,
      attempts = 0;
    const store = createStore();
    const entry = {
      panel,
      restart: () => {
        attempts = 0;
        connect();
      },
    };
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
      clearTimeout(retry);
      stop?.abort();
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
    // The bridge already handles link recovery. Only replace a dead bridge, or one
    // explicitly detached by the user. Commit the new replay as a single snapshot.
    function connect() {
      clearTimeout(retry);
      clearTimeout(deadline);
      clearTimeout(timer);
      timer = undefined;
      stop?.abort();
      stop = new AbortController();
      const { signal } = stop;
      if (loaded) {
        failure = 'Reconnecting…';
        sync();
      }
      deadline = setTimeout(() => {
        failure = 'Replay timed out. Use Gorynych: Reconnect Active Session.';
        sync();
        stop.abort();
      }, 120000);
      void (async () => {
        try {
          await watch(row, signal, (event) => {
            if (signal.aborted) return;
            if (event.type === 'snapshot') {
              clearTimeout(deadline);
              store.reset(id);
              if (event.state) store.restore(event.state);
              loaded = true;
              failure = undefined;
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
          throw new Error('Bridge stopped');
        } catch (error) {
          if (signal.aborted) return;
          clearTimeout(deadline);
          failure = String(error.message || error);
          if (loaded && attempts < 3) {
            failure += ' · Retrying…';
            retry = setTimeout(connect, 1000 * 2 ** attempts++);
          }
          sync();
        }
      })();
    }
    connect();
    return panel;
  }
  open.reconnect = () => {
    const current = [...tabs.values()].find((e) => e.panel.active);
    current?.restart();
  };
  return open;
}
module.exports = { editors };
