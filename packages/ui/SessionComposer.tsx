import { useEffect, useState } from 'react';
import { Composer } from '@acpira-ui/chat/Composer';
import { composerControls } from './composerControls';

const noAction = () => {};
const noFiles = async () => [];

export interface SessionComposerProps {
  sessionId: string;
  agent: string;
  cwd: string;
  blocked?: string;
  configOptions?: unknown[];
  setOption?: (configId: string, value: string) => Promise<void>;
  commands?: { name: string; description: string; input?: { hint: string } | null }[];
  images?: boolean;
  send: (
    text: string,
    attachments?: { name: string; mimeType: string; data: string }[],
  ) => Promise<void>;
}

// Render inside the shell's ShellLayerContext and appearance provider.
export function SessionComposer({
  sessionId,
  agent,
  cwd,
  blocked,
  send,
  configOptions = [],
  setOption,
  commands = [],
  images = false,
}: SessionComposerProps) {
  const [notice, setNotice] = useState('');
  useEffect(() => {
    setNotice('');
  }, [blocked]);
  const key = JSON.stringify([agent, sessionId]);
  return (
    <div>
      {blocked && <style>{'.session-composer-blocked .send-btn { display: none; }'}</style>}
      <div className={blocked ? 'session-composer-blocked' : undefined}>
        <Composer
          running={false}
          theme="dark"
          controls={composerControls(configOptions)}
          controlsLocked={!!blocked || !setOption}
          commands={commands.map(({ input, ...command }) => ({
            ...command,
            ...(input ? { input } : {}),
          }))}
          cwd={cwd}
          draftKey={key}
          resetKey={key}
          sessionId={sessionId}
          allowAttachments
          onSend={async (text, attachments) => {
            if (blocked) throw new Error(blocked);
            const imageAttachments = [];
            const blocks = [text];
            for (const a of attachments) {
              if (a.kind === 'text') blocks.push('Attached text: ' + a.name + '\n' + a.text);
              else if (a.kind === 'image' && images && /^image\/(png|jpeg|webp|gif)$/.test(a.mimeType))
                imageAttachments.push({ name: a.name ?? 'image', mimeType: a.mimeType, data: a.data });
              else
                throw new Error(
                  images
                    ? 'Attach text or PNG, JPEG, GIF or WebP images.'
                    : 'This agent only accepts text attachments.',
                );
            }
            if (
              imageAttachments.length > 8 ||
              imageAttachments.reduce((n, a) => n + a.data.length, 0) > 8 * 1024 * 1024
            )
              throw Error('Use up to eight images and 8 MiB of encoded image data.');
            setNotice('');
            await send(
              blocks.filter(Boolean).join('\n\n'),
              imageAttachments.length ? imageAttachments : undefined,
            );
          }}
          onSearchFiles={noFiles}
          onNotice={setNotice}
          onStop={noAction}
          onSetMode={noAction}
          onSetConfig={(id, value) => {
            if (blocked || !setOption) return;
            const option = composerControls(configOptions).options.find((o) => o.id === id);
            if (!option?.options.some((o) => o.id === value)) return;
            void setOption(id, value).catch((error) =>
              setNotice(error instanceof Error ? error.message : String(error)),
            );
          }}
          onCompact={noAction}
        />
      </div>
      {blocked && <p role="status">{blocked}</p>}
      {notice && notice !== blocked && (
        <p role="status">
          {notice}{' '}
          <button type="button" onClick={() => setNotice('')}>
            Dismiss
          </button>
        </p>
      )}
    </div>
  );
}
