import assert from 'node:assert/strict';
import {lstat} from 'node:fs/promises';
import {registerHooks} from 'node:module';
import path from 'node:path';
import {test} from 'node:test';

import type {ExtensionAPI} from '@earendil-works/pi-coding-agent';

import {setup} from '../helpers.ts';

// emulate a host that resolves alternate spellings for reads but not writes
export const resolveToCwd = (file: string, cwd: string): string => path.resolve(cwd, file);

export const readCandidates = (file: string, cwd: string): {absolutePath: string}[] =>
  [file, file.replace("'", '’')].map(name => ({absolutePath: resolveToCwd(name, cwd)}));

export const findExisting = (
  candidates: ReturnType<typeof readCandidates>,
  probe: typeof lstat,
): Promise<{candidate: {absolutePath: string}}> => {
  assert.equal(probe, lstat);
  const [, alternate] = candidates;
  assert.ok(alternate);
  return Promise.resolve({candidate: alternate});
};

test('records the path selected by the host rather than the spelling in the read call', async t => {
  await setup(t);

  const hooks = registerHooks({
    resolve(name, context, next) {
      return name === './dist/core/tools/path-utils.js'
        ? {url: import.meta.url, shortCircuit: true}
        : next(name, context);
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

  await dispatch('resources_discover', {});
  await dispatch('tool_result', {toolName: 'read', input: {path: "it's.txt"}});
  assert.deepEqual(update.mock.calls.at(-1)?.arguments[0].reads, [{path: '/project/it’s.txt'}]);
});
