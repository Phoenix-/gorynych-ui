'use strict';
const { randomUUID } = require('node:crypto');

// A request can only be answered by its original panel and connection.
function requests(panel, send) {
  const items = new Map();
  function list() {
    return [...items.values()].map(({ request }) => request);
  }
  function publish() {
    send({ type: 'requests', requests: list() });
  }
  function ask(connection, method, params, individual) {
    const signal = AbortSignal.any([connection, individual]);
    return new Promise((resolve, reject) => {
      signal.throwIfAborted();
      const id = randomUUID();
      const abort = () => {
        items.delete(id);
        publish();
        reject(signal.reason);
      };
      signal.addEventListener('abort', abort, { once: true });
      items.set(id, {
        request: { id, method, params },
        answer(result) {
          if (signal.aborted) return;
          signal.removeEventListener('abort', abort);
          items.delete(id);
          publish();
          resolve(result);
        },
      });
      publish();
    });
  }
  function answer({ id, result }) {
    const item = items.get(id);
    if (!item || !panel.active || !result) return;
    const { method, params } = item.request;
    if (method === 'session/request_permission') {
      const choice = result.outcome;
      if (
        choice?.outcome !== 'cancelled' &&
        !(choice?.outcome === 'selected' && params.options?.some((o) => o.optionId === choice.optionId))
      )
        return;
    } else if (!['accept', 'decline', 'cancel'].includes(result.action)) return;
    item.answer(result);
  }
  return { ask, answer, list };
}
module.exports = { requests };
