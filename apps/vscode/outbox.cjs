'use strict';
const { randomUUID } = require('node:crypto');

// The host binds a single-use ticket to a panel and its current activity state.
// The webview never supplies a service executable, session ID, adapter or cwd.
function outbox(submit) {
  const flights = new Map();
  const views = new Map();
  function attach(key, panel, send, source) {
    let activity = 'unknown',
      readOnly = false,
      ticket;
    function model() {
      const receipt = flights.get(key);
      const blocked = !submit
        ? 'Observer only'
        : readOnly
          ? 'Read-only session'
          : receipt?.error
            ? 'Review the previous message before sending again'
            : receipt
              ? 'Waiting for the turn to finish'
              : activity === 'running'
                ? 'Agent is working'
                : activity === 'requires_action'
                  ? 'Action needed in the interactive client'
                  : activity !== 'idle'
                    ? 'Waiting for session status'
                    : undefined;
      if (blocked) ticket = undefined;
      else ticket ??= randomUUID();
      return {
        activity,
        readOnly,
        ticket,
        blocked,
        pending: !!receipt && !receipt.error,
        recovery: receipt?.error
          ? { text: receipt.text, error: receipt.error, uncertain: receipt.uncertain, id: receipt.id }
          : undefined,
      };
    }
    function refresh() {
      send({ type: 'composer', composer: model() });
    }
    views.set(key, refresh);
    function receive(message) {
      if (views.get(key) !== refresh) return;
      if (message?.type === 'dismiss') {
        const previous = flights.get(key);
        if (previous?.error && previous.id === message.id) {
          flights.delete(key);
          refresh();
        }
        return;
      }
      if (message?.type !== 'submit' || typeof message.id !== 'string') return;
      const { id, text } = message;
      const row = source();
      const reason = model().blocked;
      if (
        reason ||
        !panel.active ||
        !row ||
        !ticket ||
        ticket !== message.ticket ||
        typeof text !== 'string' ||
        !text.trim()
      ) {
        send({
          type: 'receipt',
          id,
          error: reason || 'Session changed. Check the active tab and try again.',
        });
        return;
      }
      const flight = { id, text, controller: new AbortController() };
      flights.set(key, flight);
      ticket = undefined;
      refresh();
      send({ type: 'receipt', id });
      void (async () => {
        try {
          await submit(row, text, flight.controller.signal);
          flights.delete(key);
        } catch (error) {
          flight.error = String(error?.message || error || 'Send failed');
          flight.uncertain = !!error?.uncertain;
        }
        views.get(key)?.();
      })();
    }
    return {
      model,
      receive,
      update(event) {
        activity = event?.state ?? 'unknown';
        readOnly = event?.readOnly === true;
        refresh();
      },
      detach() {
        if (views.get(key) === refresh) views.delete(key);
      },
    };
  }
  return {
    attach,
    dispose() {
      views.clear();
      for (const flight of flights.values()) flight.controller.abort();
      flights.clear();
    },
  };
}
module.exports = { outbox };
