import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test} from 'node:test';

import type {ExtensionAPI} from '@earendil-works/pi-coding-agent';

import {setup} from '../helpers.ts';

// simulate bundled hosts that do not ship the internal path utility
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name === './dist/core/tools/path-utils.js') {
      throw new Error('not bundled');
    }

    return next(name, context);
  },
});

const {tracker} = await import('../../app/lib/changes.ts').finally(() => hooks.deregister());

for (const [platform, file, expected] of [
  ['linux', 'a', '/project/a'],
  ['linux', 'file:///project/b%20c', '/project/b c'],
  ['linux', 'file://%', undefined],
  ['darwin', '/private/tmp/hidden', undefined],
  ['win32', '/TEMP/hidden', undefined],
] as const) {
  test(`bundled ${platform} ${expected ? 'resolves' : 'ignores'} ${file}`, async t => {
    await setup(t);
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

    await dispatch('resources_discover', {});
    process.env['TEMP'] = '/Temp';
    const host = t.mock.property(process, 'platform', platform);

    await dispatch('tool_result', {toolName: 'read', input: {path: file}});
    host.mock.restore();

    assert.deepEqual(
      update.mock.calls.at(-1)?.arguments[0].reads,
      expected ? [{path: expected}] : [],
    );
  });
}
