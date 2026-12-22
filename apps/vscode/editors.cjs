'use strict';

// One subscription per editor. Only the extension host owns the bridge.
function editors(
  context,
  createPanel,
  watch,
  createStore,
  resolveSession,
  submit,
  configure,
  endpoint = 'local',
  control,
  updateStatus = () => {},
) {
  const outgoing = require('./outbox.cjs').outbox(submit, configure);
  const tabs = new Map();
  context.subscriptions.push({
    dispose() {
      for (const { panel } of [...tabs.values()]) panel.dispose();
      outgoing.dispose();
    },
  });
  function open(row, column, restored, handoff) {
    const { agent, session } = row;
    const id = session.sessionId;
    const key = JSON.stringify([agent, id]);
    const draftKey = 'composer.v1.' + JSON.stringify([endpoint, agent, id]);
    const existing = tabs.get(key);
    if (existing) {
      handoff?.reject(new Error('Session already open'));
      restored?.dispose();
      existing.panel.reveal(existing.panel.viewColumn);
      return existing.panel;
    }

    const panel = createPanel(session.title || id, column, restored);
    let source = restored || row.recover ? undefined : row;
    const preferenceKey = 'requests.v1.' + JSON.stringify([endpoint, agent, id]);
    let preference = context.workspaceState?.get(preferenceKey);
    let stop,
      interactive = !!handoff,
      steering = false,
      controlling = false;
    let activity = 'unknown',
      unread = false,
      asking = false,
      lastStatus;
    function publishStatus() {
      if (tabs.get(key) !== entry) return;
      const state = asking ? 'requires_action' : activity;
      if (lastStatus?.state === state && lastStatus.unread === unread) return;
      lastStatus = { state, unread };
      updateStatus(row, lastStatus);
    }
    const inbox = require('./requests.cjs').requests(panel, (message) => {
      asking = message.requests.length > 0;
      publishStatus();
      send(message);
    });
    let deadline,
      retry,
      attempts = 0;
    const store = createStore();
    const entry = {
      row,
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
    const composer = outgoing.attach(key, panel, send, () =>
      loaded && !failure ? source : undefined,
    );
    function sync() {
      if (!ready || !tabs.has(key)) return;
      pending = [];
      send({
        type: 'state',
        agent,
        sessionId: id,
        interactive,
        steering,
        requests: inbox.list(),
        draft: context.workspaceState?.get(draftKey),
        cwd: source?.session.cwd || '',
        composer: composer.model(),
        loaded,
        state: store.get(id),
        failure,
      });
    }
    panel.onDidDispose(() => {
      handoff?.reject(new Error('New session closed before loading'));
      handoff = undefined;
      tabs.delete(key);
      updateStatus(row, undefined);
      composer.detach();
      clearTimeout(timer);
      clearTimeout(deadline);
      clearTimeout(retry);
      stop?.abort();
    });
    panel.webview.onDidReceiveMessage((message) => {
      if (tabs.get(key) !== entry) return;
      if (message?.type === 'answer') return inbox.answer(message);
      if (
        message?.type === 'ownership' &&
        panel.active &&
        source &&
        loaded &&
        !failure &&
        typeof message.enabled === 'boolean' &&
        interactive !== message.enabled
      ) {
        if (!interactive && composer.model().readOnly) return;
        interactive = preference = message.enabled;
        void context.workspaceState
          ?.update(preferenceKey, preference)
          .then(undefined, () =>
            send({ type: 'draftError', error: 'Could not save request preference.' }),
          );
        connect();
        return;
      }
      if (message?.type === 'turn') {
        const { activity, readOnly } = composer.model();
        const { action, text, id: token } = message;
        const reply = (error) => send({ type: 'turnResult', id: token, error });
        if (
          !panel.active ||
          !source ||
          !loaded ||
          failure ||
          !control ||
          controlling ||
          activity !== 'running' ||
          readOnly ||
          !(
            action === 'cancel' ||
            (action === 'steer' && steering && typeof text === 'string' && text.trim())
          )
        )
          return reply('Turn control unavailable');
        controlling = true;
        void control(
          source,
          action,
          text,
          AbortSignal.any([stop.signal, AbortSignal.timeout(60000)]),
        )
          .then(
            () => reply(),
            (error) => reply(String(error?.message || error)),
          )
          .finally(() => {
            controlling = false;
          });
        return;
      }
      if (message?.type === 'draft' && context.workspaceState && tabs.get(key) === entry) {
        const draft = message.draft;
        if (!draft || typeof draft.text !== 'string' || !Array.isArray(draft.drafts)) return;
        if (JSON.stringify(draft).length > 8 * 1024 * 1024) {
          send({
            type: 'draftError',
            error: 'Draft exceeds 8 MiB. Only the previous version is saved.',
          });
          return;
        }
        void Promise.resolve(
          context.workspaceState.update(
            draftKey,
            draft.text || draft.drafts.length ? draft : undefined,
          ),
        ).then(
          () => send({ type: 'draftError', error: '' }),
          () => send({ type: 'draftError', error: 'Cannot save draft. Copy it before closing.' }),
        );
        return;
      }
      if (message?.type !== 'ready') return composer.receive(message);
      ready = true;
      sync();
    });
    let visible = panel.visible;
    panel.onDidChangeViewState(() => {
      const shown = !visible && panel.visible;
      visible = panel.visible;
      if (panel.active && unread) {
        unread = false;
        publishStatus();
      }
      if (shown) sync();
    });
    // The bridge already handles link recovery. Only replace a dead bridge, or one
    // explicitly detached by the user. Commit the new replay as a single snapshot.
    function connect() {
      clearTimeout(retry);
      clearTimeout(deadline);
      clearTimeout(timer);
      timer = undefined;
      activity = 'unknown';
      stop?.abort();
      publishStatus();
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
        handoff?.reject(error);
        handoff = undefined;
        activity = 'disconnected';
        stop.abort();
        publishStatus();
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
          // New sessions have always been interactive. Followers of older services
          // opt in explicitly to avoid taking the only request away from another editor.
          const writable = source.session._meta?.['gorynych/interactivity'] !== 'read-only';
          interactive = writable && (preference ?? (interactive || source.sharedRequests === true));
          await watch(
            source,
            signal,
            (event) => {
              if (signal.aborted) return;
              if (event.type === 'activity' && loaded) {
                activity = event.state;
                publishStatus();
                composer.update(event);
                return;
              }
              if (event.type === 'snapshot') {
                clearTimeout(deadline);
                store.reset(id);
                if (event.state) store.restore(event.state);
                steering = event.steering === true;
                composer.options(
                  event.result?.configOptions ?? source.configOptions ?? [],
                  event.state?.metadata ?? [],
                  event.images,
                );
                loaded = true;
                handoff?.resolve();
                handoff = undefined;
                attempts = 0;
                failure = undefined;
                sync();
              } else if (event.type === 'update' && event.notification.sessionId === id) {
                store.apply(event.notification);
                composer.metadata(event.notification.update);
                const u = event.notification.update;
                if (
                  !panel.active &&
                  !unread &&
                  u.sessionUpdate === 'agent_message_chunk' &&
                  u.content?.type === 'text' &&
                  u.content.text?.trim()
                ) {
                  unread = true;
                  publishStatus();
                }
                if (u.sessionUpdate === 'session_info_update' && u.title) panel.title = u.title;
                if (!ready || !panel.visible) return;
                pending.push(event.notification);
                timer ??= setTimeout(() => {
                  timer = undefined;
                  if (pending.length && panel.visible) send({ type: 'updates', updates: pending });
                  pending = [];
                }, 50);
              }
            },
            interactive
              ? (method, params, individual) => inbox.ask(signal, method, params, individual)
              : undefined,
          );
          throw new Error('Bridge stopped');
        } catch (error) {
          failed(error);
        }
      })();
    }
    connect();
    return panel;
  }
  const active = () => [...tabs.values()].find((entry) => entry.panel.active);
  open.activeRow = () => active()?.row;
  open.reconnect = () => active()?.restart();
  return open;
}
module.exports = { editors };
