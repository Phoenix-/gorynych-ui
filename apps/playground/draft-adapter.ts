import { useEffect } from 'react';
import { useComposerDraft as upstream, writeMainComposer } from '@acpira-ui/chat/useComposerDraft';
import type { Draft } from '@acpira/shared/transcript';
export * from '@acpira-ui/chat/useComposerDraft';

type Saved = { text: string; drafts: Draft[] };
let field: ReturnType<typeof upstream> | undefined;
export function draftText() {
  if (!field || field.drafts.length || !field.text.trim())
    throw Error('Use a non-empty text draft without attachments.');
  return field.text;
}
export function clearIfUnchanged(sent: string) {
  if (field?.text === sent && !field.drafts.length)
    field.setText((current) => (current === sent ? '' : current));
}
let channel: { key: string; save: (value: Saved) => void } | undefined;
// One webview owns exactly one host-selected session. Seed Acpira before the first render.
export function bindDraft(key: string, initial: Saved | undefined, save: (value: Saved) => void) {
  channel = { key, save };
  if (initial) writeMainComposer(initial.text, true, key, initial.drafts);
}
export function useComposerDraft(...args: Parameters<typeof upstream>) {
  const value = upstream(...args);
  const key = args[0];
  useEffect(() => {
    if (channel && channel.key === key) {
      field = value;
      channel.save({ text: value.text, drafts: value.drafts });
    }
  }, [key, value.text, value.drafts]);
  return value;
}
