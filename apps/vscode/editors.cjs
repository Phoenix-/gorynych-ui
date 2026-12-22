'use strict';

// One subscription per editor. Only the extension host owns the bridge.
function editors(context, createPanel, watch, createStore, resolveSession, submit) {
  const outgoing = require('./outbox.cjs').outbox(submit);
  const tabs = new Map();
  context.subscriptions.push({
    dispose() {
      for (const { panel } of [...tabs.values()]) panel.dispose();
      outgoing.dispose();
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
    let source = restored ? undefined : row;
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
    const composer = outgoing.attach(key, panel, send, () => (loaded && !failure ? source : undefined));
    function sync() {
      if (!ready || !tabs.has(key)) return;
      pending = [];
      send({
        type: 'state',
        agent,
        sessionId: id,
        cwd: source?.session.cwd || '',
        composer: composer.model(),
        loaded,
        state: store.get(id),
        failure,
      });
    }
    panel.onDidDispose(() => {
      tabs.delete(key);
      composer.detach();
      clearTimeout(timer);
      clearTimeout(deadline);
      clearTimeout(retry);
      stop?.abort();
    });
    panel.webview.onDidReceiveMessage((message) => {
      if (message?.type !== 'ready') return composer.receive(message);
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
      composer.update();
      if (loaded) {
        failure = 'Reconnecting…';
        sync();
      }
      function failed(error) {
        if (signal.aborted) return;
        clearTimeout(deadline);
        stop.abort();
        composer.update();
        failure = String(error?.message || error);
        if ((loaded || restored) && attempts < 3) {
          failure += ' · Retrying…';
          retry = setTimeout(connect, 1000 * 2 ** attempts++);
        } else {
          failure += ' · Use Gorynych: Reconnect Active Session.';
        }
        sync();
      }
      deadline = setTimeout(() => failed(new Error('Replay timed out')), 120000);
      void (async () => {
        try {
          if (!source) {
            const resolved = await resolveSession(agent, id);
            if (signal.aborted) return;
            if (!resolved) throw new Error('Session is no longer listed');
            source = resolved;
            panel.title = resolved.session.title || id;
          }
          await watch(source, signal, (event) => {
            if (signal.aborted) return;
            if (event.type === 'activity' && loaded) {
              composer.update(event);
              return;
            }
            if (event.type === 'snapshot') {
              clearTimeout(deadline);
              store.reset(id);
              if (event.state) store.restore(event.state);
              loaded = true;
              attempts = 0;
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
          failed(error);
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
