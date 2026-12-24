import { useRef, type ReactNode } from 'react';
import type { Turn } from '@acpira/shared/transcript';
import { Thread } from '@acpira-ui/shell/Thread';
import { AppearanceContext, appearanceDataAttrs, BASE_APPEARANCE } from '@acpira-ui/appearance';
import { registerCssProperties } from '@acpira-ui/registerProperties';
import { ShellLayerContext } from '@acpira-ui/ui/Popover';

registerCssProperties();

// An observer receives other clients' turns without owning their prompt lifecycle.
// Keep intermediate replies visible even when the most recent block is a tool.
const transcriptAppearance = { ...BASE_APPEARANCE, fold: 'cursor' as const };

export function ThreadPreview({
  turns,
  agent,
  status,
  failure,
  composer,
  running = false,
  loaded = true,
}: {
  turns: Turn[];
  agent?: string;
  status?: string;
  failure?: string;
  composer?: ReactNode;
  running?: boolean;
  loaded?: boolean;
}) {
  const shell = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={shell}
      className="acp-shell playground"
      data-theme="dark"
      {...appearanceDataAttrs(transcriptAppearance)}
    >
      <ShellLayerContext.Provider value={shell}>
        <header>
          <strong>{agent || 'Thread playground'}</strong>
          <span
            role="status"
            style={
              failure ? { color: 'var(--vscode-errorForeground)', overflowWrap: 'anywhere' } : undefined
            }
          >
            {failure ? 'Disconnected · ' + failure : status || 'Synthetic fixture · offline'}
          </span>
        </header>
        {agent && !turns.length ? (
          <div style={{ padding: 24, flex: 1, minHeight: 0, overflow: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'safe center', gap: 16 }}>
            {loaded && !failure && (
              <img src={new URL('../../apps/vscode/mark.svg', import.meta.url).href}
                alt="Gorynych" style={{ width: 'min(144px, 40%, 24vh)' }} />
            )}
            {failure
              ? 'To retry now, run Gorynych: Reconnect Active Session.'
              : loaded
                ? 'No messages yet.'
                : 'Loading session history…'}
          </div>
        ) : (
          <AppearanceContext.Provider value={transcriptAppearance}>
            <Thread
              turns={turns}
              running={running}
              wide={false}
              replayKey={0}
              agents={[]}
              agentId={agent || 'fixture'}
              onPermission={() => {}}
            />
          </AppearanceContext.Provider>
        )}
        {composer && (
          <AppearanceContext.Provider value={transcriptAppearance}>
            {composer}
          </AppearanceContext.Provider>
        )}
      </ShellLayerContext.Provider>
    </div>
  );
}
