'use strict';
const { randomUUID } = require('node:crypto');

// The host binds a single-use ticket to a panel and its current activity state.
// The webview never supplies a service executable, session ID, adapter or cwd.
function outbox(submit, configure) {
  const flights = new Map();
  const views = new Map();
  function attach(key, panel, send, source) {
    let activity = 'unknown',
      readOnly = false,
      ticket;
    let configOptions = [],
      commands = [],
      images = false,
      revision = 0;
    function metadata(update, publish = true) {
      if (update.sessionUpdate === 'config_option_update') {
        configOptions = update.configOptions ?? [];
        revision++;
        ticket = undefined;
      } else if (update.sessionUpdate === 'available_commands_update')
        commands = update.availableCommands ?? [];
      else return;
      if (publish) refresh();
    }
    function model() {
      const receipt = flights.get(key);
      const blocked = !submit
        ? 'Observer only'
        : readOnly
          ? 'Read-only session'
          : receipt?.config
            ? 'Updating session settings'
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
        configOptions,
        commands,
        images,
        readOnly,
        ticket,
        blocked,
        pending: !!receipt && !receipt.error,
        recovery: receipt?.error
          ? {
              attachments: receipt.attachments,
              text: receipt.text,
              error: receipt.error,
              uncertain: receipt.uncertain,
              id: receipt.id,
            }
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
      const config = message?.type === 'configure';
      if ((!config && message?.type !== 'submit') || typeof message.id !== 'string') return;
      const { id, text, attachments = [] } = message;
      const row = source();
      const reason = model().blocked;
      if (
        reason ||
        !panel.active ||
        !row ||
        !ticket ||
        ticket !== message.ticket ||
        (config
          ? !configure ||
            typeof message.configId !== 'string' ||
            typeof message.value !== 'string' ||
            !configOptions.some(
              (c) =>
                c.id === message.configId &&
                ['model', 'model_config', 'thought_level'].includes(c.category),
            )
          : typeof text !== 'string' ||
            !Array.isArray(attachments) ||
            (!images && attachments.length) ||
            (!text.trim() && !attachments.length))
      ) {
        send({
          type: 'receipt',
          id,
          error: reason || 'Session changed. Check the active tab and try again.',
        });
        return;
      }
      const flight = { id, text, config, attachments, controller: new AbortController() };
      flights.set(key, flight);
      ticket = undefined;
      refresh();
      if (config) {
        const version = revision;
        void (async () => {
          let error;
          try {
            const next = await configure(
              row,
              message.configId,
              message.value,
              AbortSignal.any([flight.controller.signal, AbortSignal.timeout(60000)]),
            );
            if (version === revision) configOptions = next;
          } catch (e) {
            error = String(e?.message || e);
          } finally {
            flights.delete(key);
            views.get(key)?.();
            send({ type: 'receipt', id, error });
          }
        })();
        return;
      }
      send({ type: 'receipt', id });
      void (async () => {
        try {
          await submit(row, text, flight.controller.signal, attachments);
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
      metadata,
      options(options, events, canImage) {
        revision++;
        ticket = undefined;
        commands = [];
        images = canImage === true;
        configOptions = [];
        for (const event of events) metadata(event, false);
        if (options.length) configOptions = options;
      },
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
