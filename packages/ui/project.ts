import type { SessionSnapshot } from '../session-state/index.ts';
import type { Turn, AgentTurn, ToolContent } from '../../vendor/acpira/packages/shared/transcript.ts';

// ACP content that Acpira cannot render natively remains visible as structured text.
function contentText(content: unknown): string {
  if (
    content &&
    typeof content === 'object' &&
    'type' in content &&
    content.type === 'text' &&
    'text' in content &&
    typeof content.text === 'string'
  )
    return content.text;
  return JSON.stringify(content) ?? '';
}

function fileLines(text: string): string[] {
  if (!text) return [];
  const lines = text.split(/\r\n|\n/);
  if (text.endsWith('\n')) lines.pop();
  return lines;
}

export function project(snapshot: SessionSnapshot): Turn[] {
  const turns: Turn[] = [];
  const messages = new Map<string, { markdown: string }>();
  let previous = '';
  let currentAgent: AgentTurn | undefined;
  const agent = () => {
    if (!currentAgent) {
      currentAgent = { role: 'agent', blocks: [] };
      turns.push(currentAgent);
    }
    return currentAgent;
  };
  snapshot.blocks.forEach((block, index) => {
    if (block.type === 'tool') {
      const d = block.details;
      const contents: ToolContent[] = (d.content ?? []).map((item) => {
        if (item.type === 'diff') {
          const oldText = item.oldText ?? '';
          const newText = item.newText;
          const lines: Extract<ToolContent, { type: 'diff' }>['lines'] = [];
          // Keep common edges as context in the linear-time fallback for whole-file edits.
          const left = fileLines(oldText),
            right = fileLines(newText);
          const shorter = Math.min(left.length, right.length);
          let prefix = 0,
            suffix = 0;
          while (prefix < shorter && left[prefix] === right[prefix]) prefix++;
          while (suffix < shorter - prefix && left.at(-suffix - 1) === right.at(-suffix - 1)) suffix++;
          const context = (i: number, j: number) =>
            lines.push({ kind: 'ctx', text: ' ' + left[i], oldLine: i + 1, newLine: j + 1 });
          for (let i = 0; i < prefix; i++) context(i, i);
          for (let i = prefix; i < left.length - suffix; i++)
            lines.push({ kind: 'del', text: '-' + left[i], oldLine: i + 1 });
          for (let i = prefix; i < right.length - suffix; i++)
            lines.push({ kind: 'add', text: '+' + right[i], newLine: i + 1 });
          for (let i = suffix; i > 0; i--) context(left.length - i, right.length - i);
          return { type: 'diff', lines, source: { path: item.path, oldText, newText } };
        }
        return {
          type: 'text',
          text: item.type === 'content' ? contentText(item.content) : JSON.stringify(item),
        };
      });
      if (!contents.length && d.rawOutput != null)
        contents.push({
          type: 'text',
          text: typeof d.rawOutput === 'string' ? d.rawOutput : JSON.stringify(d.rawOutput),
        });
      const diffs = contents.filter(
        (item): item is Extract<ToolContent, { type: 'diff' }> => item.type === 'diff',
      );
      const diffStat = diffs.length ? { add: 0, del: 0 } : undefined;
      for (const diff of diffs)
        for (const line of diff.lines) {
          if (line.kind === 'add') diffStat!.add++;
          if (line.kind === 'del') diffStat!.del++;
        }
      agent().blocks.push({
        type: 'tool_call',
        id: `tool:${index}:${block.toolCallId}`,
        kind: d.kind ?? 'other',
        verb: d.title ?? 'Tool',
        status: d.status ?? 'pending',
        target: diffs[0]?.source?.path,
        diffStat,
        locations: d.locations?.map((l) => ({
          path: l.path,
          ...(l.line != null ? { line: l.line } : {}),
        })),
        ...(contents.length
          ? { content: contents[0], ...(contents.length > 1 ? { contents } : {}) }
          : {}),
        ...(d.rawInput != null ? { toolInput: JSON.stringify(d.rawInput, null, 2) } : {}),
      });
      previous = 'tool';
      return;
    }
    const u = block.update;
    const kind = u.sessionUpdate;
    if (kind === 'session_message' || kind === 'session_message_chunk') {
      let target = messages.get(u.messageId);
      if (!target) {
        const created = { type: 'text' as const, id: `session-message:${index}`, markdown: '' };
        agent().blocks.push(created);
        messages.set(u.messageId, created);
        target = created;
      }
      if (kind === 'session_message') {
        if (u.content !== undefined) target.markdown = (u.content ?? []).map(contentText).join('');
      } else target.markdown += contentText(u.content);
      previous = kind;
      return;
    }
    const text = contentText(u.content);
    if (kind === 'user_message_chunk') {
      currentAgent = undefined;
      const last = turns[turns.length - 1];
      const userKey = kind + ':' + ('messageId' in u ? (u.messageId ?? '') : '');
      if (previous === userKey && last?.role === 'user') last.text += text;
      else turns.push({ role: 'user', id: `user:${index}`, text });
    } else {
      const blocks = agent().blocks;
      const last = blocks[blocks.length - 1];
      const id = 'messageId' in u ? u.messageId : undefined;
      const key = `${kind}:${id ?? ''}`;
      if (previous === key && last?.type === 'text' && kind === 'agent_message_chunk')
        last.markdown += text;
      else if (previous === key && last?.type === 'thought' && kind === 'agent_thought_chunk')
        last.text += text;
      else if (kind === 'agent_thought_chunk') blocks.push({ type: 'thought', text });
      else blocks.push({ type: 'text', id: `message:${index}`, markdown: text });
      previous = key;
      return;
    }
    previous = kind + ':' + ('messageId' in u ? (u.messageId ?? '') : '');
  });
  return turns;
}
