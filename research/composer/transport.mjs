export function createTransport() {
  const messages = [];
  return {
    send(session, text, attachments) {
      messages.push(structuredClone({ session, text, attachments }));
    },
    snapshot() { return structuredClone(messages); },
  };
}
