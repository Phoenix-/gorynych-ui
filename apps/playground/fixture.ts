import type { Turn } from '@acpira/shared/transcript';

// Synthetic data only. Repeated exchanges make scrolling observable.
export const fixture: Turn[] = Array.from({ length: 28 }, (_, i): Turn[] => [
  { role: 'user', text: `Review iteration ${i + 1}: please check the change and summarize the result.` },
  { role: 'agent', stop: 'end_turn', blocks: [
    { type: 'thought', text: 'I will inspect the relevant code and verify the change.' },
    { type: 'tool_call', id: `read-${i}`, kind: 'read', verb: 'Read', target: 'src/example.ts', status: 'completed', content: { type: 'text', text: 'export function greet(name: string) {\n  return `Hello ${name}`;\n}' } },
    { type: 'tool_call', id: `edit-${i}`, kind: 'edit', verb: 'Edit', target: 'src/example.ts', status: 'completed', diffStat: { add: 1, del: 1 }, content: { type: 'diff', lines: [
      { kind: 'hunk', text: '@@ -1,3 +1,3 @@' },
      { kind: 'ctx', text: ' export function greet(name: string) {' },
      { kind: 'del', text: '-  return `Hello ${name}`;' },
      { kind: 'add', text: '+  return `Hello, ${name}!`;' },
      { kind: 'ctx', text: ' }' },
    ] } },
    { type: 'text', markdown: `### Review ${i + 1}\n\nUpdated the greeting and checked the result.\n\n- **Formatting:** consistent\n- Tests: passing\n\n\`greet("Ada")\` now returns **Hello, Ada!**\n\n\`\`\`ts\ngreet("Ada");\n\`\`\`` },
  ] },
]).flat();
