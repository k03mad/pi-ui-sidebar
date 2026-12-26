import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import {writeFile} from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import path from 'node:path';
import {test, type TestContext} from 'node:test';

import type {ExtensionContext} from '@earendil-works/pi-coding-agent';

import {openComparison} from '../../app/lib/compare.ts';
import {setup} from '../helpers.ts';

const comparison = async (
  t: TestContext,
  diffCommand: unknown = `"my tool" '--diff' "" '' {original} {current}`,
  notify = t.mock.fn(),
): Promise<{
  current: string;
  notify: typeof notify;
  open: (file?: string) => Promise<void>;
  launches: childProcess.ChildProcess[];
  args: unknown[][];
  failLaunch: () => void;
}> => {
  const root = await setup(t);
  const current = path.join(root, 'a b');
  await writeFile(current, 'x');

  await writeFile(
    path.join(root, 'ext-config.json'),
    JSON.stringify({'ui-sidebar': {diffCommand}}),
  );

  const ctx = {ui: {notify}} as unknown as ExtensionContext;
  const launches: childProcess.ChildProcess[] = [];
  const args: unknown[][] = [];

  const spawn = t.mock.method(childProcess, 'spawn', (...params: unknown[]) => {
    const child = new childProcess.ChildProcess();
    t.mock.method(child, 'unref', t.mock.fn());
    launches.push(child);
    args.push(params);
    return child;
  });

  syncBuiltinESMExports();

  t.after(() => {
    spawn.mock.restore();
    syncBuiltinESMExports();
  });

  return {
    current,
    notify,
    launches,
    args,
    open: (file = current): Promise<void> => openComparison(ctx, 'before file', file),
    failLaunch: (): void => {
      spawn.mock.mockImplementationOnce(() => {
        throw new Error('spawn');
      });
    },
  };
};

test('refuses a directory in place of the current file', async t => {
  const {current, notify, open, launches} = await comparison(t);

  await open(path.dirname(current));

  assert.match(notify.mock.calls.at(-1)?.arguments[0], /no longer/u);
  assert.equal(launches.length, 0);
});

for (const diffCommand of [1, '\0', '"open', '', 'tool {current}', 'tool {original}']) {
  test(`rejects diffCommand=${JSON.stringify(diffCommand)} before launch`, async t => {
    const {notify, open, launches} = await comparison(t, diffCommand);

    await open();

    assert.match(notify.mock.calls.at(-1)?.arguments[0], /diffCommand/u);
    assert.equal(launches.length, 0);
  });
}

test('parses quoted arguments before substituting file paths', async t => {
  const {current, open, args} = await comparison(t);

  await open();

  assert.deepEqual(args[0]?.slice(0, 2), ['my tool', ['--diff', '', '', 'before file', current]]);
  const options = args[0]?.[2] as childProcess.SpawnOptions | undefined;
  assert.ok(!options?.shell);
});

test('does not report a successful exit', async t => {
  const {notify, open, launches} = await comparison(t);
  await open();
  const [child] = launches;
  assert.ok(child);

  child.emit('exit', 0);

  assert.equal(notify.mock.callCount(), 0);
});

for (const [event, value] of [
  ['exit', 1],
  ['error', Object.assign(new Error('not found'), {code: 'ENOENT'})],
] as const) {
  test(`reports a comparison failure on ${event}`, async t => {
    const {notify, open, launches} = await comparison(t);
    await open();
    const [child] = launches;
    assert.ok(child);

    child.emit(event, value);

    assert.equal(notify.mock.callCount(), 1);
    assert.match(notify.mock.calls[0]?.arguments[0], /Cannot compare/u);
    assert.equal(notify.mock.calls[0]?.arguments[1], 'error');
  });
}

test('reports a synchronous launch failure', async t => {
  const {open, notify, failLaunch} = await comparison(t);
  failLaunch();

  await open();

  assert.equal(notify.mock.callCount(), 1);
  assert.match(notify.mock.calls[0]?.arguments[0], /Cannot compare/u);
  assert.equal(notify.mock.calls[0]?.arguments[1], 'error');
});
