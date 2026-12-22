import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { composerControls } from './composerControls.ts';

test('maps only safe ACP selects including groups', () => {
  const base = {
    type: 'select',
    id: 'model',
    name: 'Model',
    category: 'model',
    currentValue: 'a',
    options: [{ group: 'g', name: 'Group', options: [{ value: 'a', name: 'A' }] }],
  };
  const result = composerControls([
    base,
    { ...base, id: 'permission_mode', category: 'model_config' },
    { ...base, category: 'mode' },
    { ...base, type: 'boolean' },
    null,
  ]);
  assert.equal(result.options.length, 1);
  assert.deepEqual(result.options[0].options[0], {
    id: 'a',
    name: 'A',
    group: { id: 'g', name: 'Group' },
  });
});
