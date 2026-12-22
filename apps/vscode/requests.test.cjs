const { test } = require('node:test');
const assert = require('node:assert/strict');
const { requests } = require('./requests.cjs');
test('only original active panel may answer once with an offered option', async () => {
  const panel = { active: false },
    box = requests(panel, () => {}),
    other = requests({ active: true }, () => {});
  const signal = new AbortController().signal;
  const p = box.ask(signal, 'session/request_permission', { options: [{ optionId: 'allow' }] }, signal);
  const [{ id }] = box.list(),
    result = { outcome: { outcome: 'selected', optionId: 'allow' } };
  box.answer({ id, result });
  other.answer({ id, result });
  panel.active = true;
  box.answer({ id, result: { outcome: { outcome: 'selected', optionId: 'bogus' } } });
  assert.equal(box.list().length, 1);
  box.answer({ id, result });
  box.answer({ id, result });
  assert.deepEqual(await p, result);
  assert.deepEqual(box.list(), []);
});
test('withdrawal and disconnect clear forms without inventing a response', async () => {
  for (const index of [0, 1]) {
    const box = requests({ active: true }, () => {});
    const c = [new AbortController(), new AbortController()];
    const p = box.ask(c[0].signal, 'elicitation/create', {}, c[1].signal);
    const [{ id }] = box.list();
    c[index].abort();
    box.answer({ id, result: { action: 'accept' } });
    await assert.rejects(p);
    assert.deepEqual(box.list(), []);
  }
});
