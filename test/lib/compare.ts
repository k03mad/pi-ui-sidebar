import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import {writeFile} from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import path from 'node:path';
import {test} from 'node:test';

import type {ExtensionContext} from '@earendil-works/pi-coding-agent';

import {openComparison} from '../../app/lib/compare.ts';
import {setup} from '../helpers.ts';

test('parses quoted templates before inserting paths, reports errors and never launches invalid commands', async t => {
  const root = await setup(t);
  const config = path.join(root, 'ext-config.json');
  const current = path.join(root, 'a b');
  await writeFile(current, 'x');
  const notify = t.mock.fn();
  const ctx = {ui: {notify}} as unknown as ExtensionContext;
  const child = new childProcess.ChildProcess();
  t.mock.method(child, 'unref', t.mock.fn());
  const spawn = t.mock.method(childProcess, 'spawn', () => child);
  syncBuiltinESMExports();

  t.after(() => {
    spawn.mock.restore();
    syncBuiltinESMExports();
  });

  await openComparison(ctx, 'orig', root);
  assert.match(notify.mock.calls.at(-1)?.arguments[0], /no longer/u);

  for (const diffCommand of [1, '\0', '"open', '', 'tool {current}', 'tool {original}']) {
    await writeFile(config, JSON.stringify({'ui-sidebar': {diffCommand}}));
    await openComparison(ctx, 'orig', current);
    assert.match(notify.mock.calls.at(-1)?.arguments[0], /diffCommand/u);
  }

  assert.equal(spawn.mock.callCount(), 0);

  await writeFile(
    config,
    JSON.stringify({'ui-sidebar': {diffCommand: `"my tool" '--diff' "" '' {original} {current}`}}),
  );

  await openComparison(ctx, 'before file', current);

  assert.deepEqual(spawn.mock.calls[0]?.arguments.slice(0, 2), [
    'my tool',
    ['--diff', '', '', 'before file', current],
  ]);

  child.emit('exit', 0);
  await openComparison(ctx, 'before file', current);
  child.emit('exit', 1);
  assert.equal(notify.mock.calls.at(-1)?.arguments[1], 'error');

  spawn.mock.mockImplementationOnce(() => {
    throw new Error('spawn');
  });

  await openComparison(ctx, 'before file', current);
  assert.match(notify.mock.calls.at(-1)?.arguments[0], /Cannot compare/u);
});
