import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import {test} from 'node:test';

import {readConfig} from '../../app/lib/config.ts';
import {setup} from '../helpers.ts';

test('distinguishes missing settings from malformed tracking flags', async t => {
  const root = await setup(t);
  const file = path.join(root, 'ext-config.json');
  assert.deepEqual(await readConfig(), {});

  for (const data of [
    '{',
    'null',
    '[]',
    '1',
    ...[null, {reads: 1}, {edits: 'no'}].map(value => JSON.stringify({'ui-sidebar': value})),
  ]) {
    await writeFile(file, data);
    assert.equal(await readConfig(), undefined);
  }

  await writeFile(file, '{}');
  assert.deepEqual(await readConfig(), {});
  await writeFile(file, '{"ui-sidebar":{"edits":false}}');
  assert.deepEqual(await readConfig(), {edits: false});
});
