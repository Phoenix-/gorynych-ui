import { useEffect, useState, type ClipboardEvent, type DragEvent } from 'react';
import { Composer } from '@acpira-ui/chat/Composer';

const controls = { modes: [], options: [] };
const noAction = () => {};
const noFiles = async () => [];

export interface SessionComposerProps {
  sessionId: string;
  agent: string;
  cwd: string;
  blocked?: string;
  send: (text: string) => Promise<void>;
}

// Render inside the shell's ShellLayerContext and appearance provider.
export function SessionComposer({ sessionId, agent, cwd, blocked, send }: SessionComposerProps) {
  const [notice, setNotice] = useState('');
  useEffect(() => {
    setNotice('');
  }, [blocked]);
  const key = JSON.stringify([agent, sessionId]);
  const rejectAttachments =
    'Attachments are not supported. The original files remain available at their source.';

  const onPaste = (event: ClipboardEvent<HTMLDivElement>) => {
    const data = event.clipboardData;
    if (
      data.files.length ||
      Array.from(data.items).some((item) => item.kind === 'file') ||
      /<img\b/i.test(data.getData('text/html'))
    ) {
      // Leave plain text to the upstream textarea; files are not consumed.
      setNotice(rejectAttachments);
    }
  };
  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (Array.from(event.dataTransfer.types).some((type) => type !== 'text/plain'))
      event.preventDefault();
  };
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    if (Array.from(event.dataTransfer.types).some((type) => type !== 'text/plain')) {
      event.preventDefault();
      event.stopPropagation();
      setNotice(rejectAttachments);
    }
  };

  return (
    <div onPasteCapture={onPaste} onDragOverCapture={onDragOver} onDropCapture={onDrop}>
      {blocked && <style>{'.session-composer-blocked .send-btn { display: none; }'}</style>}
      <div className={blocked ? 'session-composer-blocked' : undefined}>
        <Composer
          running={false}
          theme="dark"
          controls={controls}
          controlsLocked
          cwd={cwd}
          draftKey={key}
          resetKey={key}
          sessionId={sessionId}
          allowAttachments={false}
          onSend={async (text, attachments) => {
            if (blocked) throw new Error(blocked);
            if (attachments.length) throw new Error(rejectAttachments);
            setNotice('');
            await send(text);
          }}
          onSearchFiles={noFiles}
          onNotice={setNotice}
          onStop={noAction}
          onSetMode={noAction}
          onSetConfig={noAction}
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
