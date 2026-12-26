import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test} from 'node:test';

import type {ExtensionAPI} from '@earendil-works/pi-coding-agent';

import {setup} from '../helpers.ts';

test('bundled hosts resolve relative paths and file URLs and ignore platform-specific temp aliases', async t => {
  await setup(t);

  const hooks = registerHooks({
    resolve(name, context, next) {
      if (name === './dist/core/tools/path-utils.js') {
        throw new Error('not bundled');
      }

      return next(name, context);
    },
  });

  t.after(() => hooks.deregister());
  const {tracker} = await import('../../app/lib/changes.ts');
  const on = t.mock.fn();
  const update = t.mock.fn();
  tracker({on} as unknown as ExtensionAPI, update);

  const ctx = {
    mode: 'tui',
    cwd: '/project',
    sessionManager: {getSessionId: (): string => 'sid'},
    ui: {notify: t.mock.fn()},
  };

  const dispatch = (name: string, event: object): Promise<void> =>
    on.mock.calls.find(c => c.arguments[0] === name)?.arguments[1](event, ctx);

  const read = (file: string): Promise<void> =>
    dispatch('tool_result', {toolName: 'read', input: {path: file}});

  await dispatch('resources_discover', {});
  const linux = t.mock.property(process, 'platform', 'linux');
  await read('a');
  linux.mock.restore();
  await read('file:///project/b%20c');
  await read('file://%');
  const platform = t.mock.property(process, 'platform', 'darwin');
  await read('/private/tmp/hidden');
  platform.mock.restore();
  const windows = t.mock.property(process, 'platform', 'win32');
  process.env['TEMP'] = '/Temp';
  await read('/TEMP/hidden');
  windows.mock.restore();

  assert.deepEqual(update.mock.calls.at(-1)?.arguments[0].reads, [
    {path: '/project/a'},
    {path: '/project/b c'},
  ]);
});
