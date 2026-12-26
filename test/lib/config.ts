import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import {test} from 'node:test';

import {readConfig} from '../../app/lib/config.ts';
import {setup} from '../helpers.ts';

test('uses defaults without a settings file', async t => {
  await setup(t);

  assert.deepEqual(await readConfig(), {});
});

for (const data of [
  '{',
  'null',
  '[]',
  '1',
  ...[null, {reads: 1}, {edits: 'no'}].map(value => JSON.stringify({'ui-sidebar': value})),
]) {
  test(`rejects malformed configuration ${data}`, async t => {
    const root = await setup(t);
    const file = path.join(root, 'ext-config.json');

    await writeFile(file, data);
    assert.equal(await readConfig(), undefined);
  });
}

test('accepts empty settings', async t => {
  const root = await setup(t);
  const file = path.join(root, 'ext-config.json');

  await writeFile(file, '{}');

  assert.deepEqual(await readConfig(), {});
});

test('respects disabled edit tracking', async t => {
  const root = await setup(t);
  const file = path.join(root, 'ext-config.json');

  await writeFile(file, '{"ui-sidebar":{"edits":false}}');

  assert.deepEqual(await readConfig(), {edits: false});
});
