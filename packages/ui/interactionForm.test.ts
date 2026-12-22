import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { choices, validate } from './interactionForm.ts';
test('validates ACP titled choices, multiselect, required and numeric limits', () => {
  const fields = {
    q: { type: 'string', oneOf: [{ const: 'a', title: 'A' }] },
    multi: { type: 'array', items: { anyOf: [{ const: 'b', title: 'B' }] }, minItems: 1 },
    count: { type: 'integer', minimum: 1 },
  };
  assert.equal(choices(fields.q)?.[0].value, 'a');
  assert.equal(validate(fields, ['q', 'multi'], { q: 'a', multi: ['b'], count: 2 }), undefined);
  assert.ok(validate(fields, ['q', 'multi'], { q: 'a', multi: [] }));
  assert.ok(validate(fields, [], { q: 'a', multi: ['b'], count: 1.5 }));
  assert.ok(validate({ bad: { type: 'object' } }, [], {}));
});
