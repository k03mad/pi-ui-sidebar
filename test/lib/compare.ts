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

  const spawn = t.mock.method(childProcess, 'spawn', () => {
    const child = new childProcess.ChildProcess();
    t.mock.method(child, 'unref', t.mock.fn());
    return child;
  });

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

  const options = spawn.mock.calls[0]?.arguments[2] as childProcess.SpawnOptions | undefined;
  assert.ok(!options?.shell);
  notify.mock.resetCalls();
  spawn.mock.calls[0]?.result?.emit('exit', 0);
  assert.equal(notify.mock.callCount(), 0);
  await openComparison(ctx, 'before file', current);
  spawn.mock.calls[1]?.result?.emit('exit', 1);
  assert.equal(notify.mock.callCount(), 1);
  await openComparison(ctx, 'before file', current);

  spawn.mock.calls[2]?.result?.emit(
    'error',
    Object.assign(new Error('not found'), {code: 'ENOENT'}),
  );

  assert.equal(notify.mock.callCount(), 2);

  spawn.mock.mockImplementationOnce(() => {
    throw new Error('spawn');
  });

  await openComparison(ctx, 'before file', current);
  assert.equal(notify.mock.callCount(), 3);

  for (const call of notify.mock.calls) {
    assert.match(call.arguments[0], /Cannot compare/u);
    assert.equal(call.arguments[1], 'error');
  }
});
