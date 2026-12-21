import { useRef } from 'react';
import type { Turn } from '@acpira/shared/transcript';
import { Thread } from '@acpira-ui/shell/Thread';
import { appearanceDataAttrs, BASE_APPEARANCE } from '@acpira-ui/appearance';
import { registerCssProperties } from '@acpira-ui/registerProperties';
import { ShellLayerContext } from '@acpira-ui/ui/Popover';

registerCssProperties();

export function ThreadPreview({ turns }: { turns: Turn[] }) {
  const shell = useRef<HTMLDivElement>(null);
  return <div ref={shell} className="acp-shell playground" data-theme="dark" {...appearanceDataAttrs(BASE_APPEARANCE)}>
    <ShellLayerContext.Provider value={shell}>
      <header><strong>Thread playground</strong><span>Synthetic fixture · offline</span></header>
      <Thread turns={turns} running={false} wide={false} replayKey={0} agents={[]} agentId="fixture" onPermission={() => {}} />
    </ShellLayerContext.Provider>
  </div>;
}
