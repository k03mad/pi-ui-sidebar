import assert from 'node:assert/strict';
import fs, {chmod, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import path from 'node:path';
import {test, type TestContext} from 'node:test';

import type {ExtensionAPI, ExtensionContext} from '@earendil-works/pi-coding-agent';

import {tracker, type History} from '../../app/lib/changes.ts';
import {storage} from '../../app/lib/storage.ts';
import {setup} from '../helpers.ts';

// map non-temporary tool paths into a private fixture; actual temp files must be ignored
const fixture = async (
  t: TestContext,
): Promise<{
  root: string;
  ctx: ExtensionContext;
  changes: ReturnType<typeof tracker>;
  notify: {mock: {callCount: () => number}};
  history: () => History | undefined;
  dispatch: (name: string, event?: object, context?: ExtensionContext) => Promise<void>;
  tool: (name: string, file: string) => object;
  change: (file: string, content: string | Buffer, name?: string) => Promise<void>;
}> => {
  const root = await setup(t);
  const cwd = '/project';

  const actual = (file: unknown): unknown =>
    typeof file === 'string' && file.startsWith(`${cwd}/`)
      ? path.join(root, path.basename(file))
      : file;

  const probes = [
    t.mock.method(
      fs,
      'lstat',
      new Proxy(fs.lstat, {
        apply: (fn, self, [file, ...args]): unknown =>
          Reflect.apply(fn, self, [actual(file), ...args]),
      }),
    ),
    t.mock.method(
      fs,
      'readFile',
      new Proxy(fs.readFile, {
        apply: (fn, self, [file, ...args]): unknown =>
          Reflect.apply(fn, self, [actual(file), ...args]),
      }),
    ),
  ];

  syncBuiltinESMExports();

  t.after(() => {
    for (const probe of probes) {
      probe.mock.restore();
    }

    syncBuiltinESMExports();
  });

  const notify = t.mock.fn();

  const ctx = {
    mode: 'tui',
    cwd,
    sessionManager: {getSessionId: () => 'id'},
    ui: {notify},
  } as unknown as ExtensionContext;

  const on = t.mock.fn();
  const update = t.mock.fn((history: History): History => history);
  const changes = tracker({on} as unknown as ExtensionAPI, update);

  const dispatch = (name: string, event: object = {}, context = ctx): Promise<void> =>
    on.mock.calls.find(c => c.arguments[0] === name)?.arguments[1](event, context);

  const tool = (name: string, file: string): object => ({
    toolName: name,
    input: {path: file},
    toolCallId: `${cwd}:${file}`,
  });

  const change = async (file: string, content: string | Buffer, name = 'write'): Promise<void> => {
    const event = tool(name, file);
    await dispatch('tool_call', event);
    await writeFile(path.join(root, file), content);
    await dispatch('tool_result', event);
  };

  return {
    changes,
    dispatch,
    change,
    ctx,
    tool,
    root,
    notify,
    history: (): History | undefined => update.mock.calls.at(-1)?.arguments[0],
  };
};

test('tracks distinct reads, hides edited paths and compares each edit with the first saved version', async t => {
  const {root, ctx, history, dispatch, changes, change, tool} = await fixture(t);
  await dispatch('turn_end');
  await dispatch('resources_discover', {}, {...ctx, mode: 'rpc'});
  await dispatch('resources_discover');
  await writeFile(path.join(root, 'a'), 'start\n');
  const read = tool('read', 'a');
  await dispatch('tool_result', read);
  await dispatch('tool_result', read);
  assert.deepEqual(history()?.reads, [{path: '/project/a'}]);
  await change('a', 'new', 'edit');

  assert.deepEqual(history()?.edits, [
    {kind: 'M', path: '/project/a', counts: {added: 1, removed: 1}},
  ]);

  assert.deepEqual(history()?.reads, []);
  await change('a', 'same counts');
  await change('a', 'start\n');
  assert.deepEqual(history()?.edits, []);
  assert.equal(history()?.reads.length, 1);
  await change('new.ts', 'a\nb');
  await change('new.ts', '');
  await change('z.ts', 'hello');
  await change('b.md', 'b');
  await dispatch('turn_end');
  await dispatch('resources_discover');
  assert.equal(history()?.edits.length, 3);
  assert.equal(await readFile((await changes.original('/project/a')) ?? '', 'utf8'), 'start\n');
  await changes.clear(ctx, 'edits');
  assert.deepEqual(history()?.edits, []);
  assert.equal(history()?.reads.length, 1);
  await changes.clear(ctx);
  assert.deepEqual(history()?.reads, []);
  assert.equal(await changes.original('/project/a'), undefined);
});

test('uses Pi’s path candidates for reads and edits but writes the exact spelling', async t => {
  const {root, dispatch, tool, history, change} = await fixture(t);
  await dispatch('resources_discover');
  const written = "@it's\u3000file.ts";
  const alternate = '@it’s file.ts';
  await writeFile(path.join(root, alternate), 'original');
  await dispatch('tool_result', tool('read', written));
  assert.deepEqual(history()?.reads, [{path: `/project/${alternate}`}]);
  const edit = tool('edit', written);
  await dispatch('tool_call', edit);
  await writeFile(path.join(root, alternate), 'edited');
  await dispatch('tool_result', edit);
  assert.equal(history()?.edits[0]?.path, `/project/${alternate}`);
  await change(written, 'new file');
  assert.ok(history()?.edits.some(row => row.path === `/project/${written}` && row.kind === 'A'));
});

test('keeps modified files visible without counts when the diff exceeds its time budget', async t => {
  const {dispatch, history, root, change} = await fixture(t);
  await dispatch('resources_discover');
  await writeFile(path.join(root, 'slow'), 'a\nb\n');
  let now = 0;

  t.mock.method(Date, 'now', () => {
    now += 50;
    return now;
  });

  await change('slow', 'b\na\n', 'edit');
  assert.deepEqual(history()?.edits, [{kind: 'M', path: '/project/slow', counts: undefined}]);
});

test('ignores temp paths, interrupted and failed calls, and avoids unsafe comparisons', async t => {
  const {root, ctx, history, dispatch, changes, change, tool} = await fixture(t);
  await dispatch('resources_discover');
  await writeFile(path.join(root, 'existing'), 'unchanged');
  await dispatch('tool_result', {...tool('read', 'existing'), isError: true});
  const failed = tool('write', 'failed');
  await dispatch('tool_call', failed);
  await dispatch('tool_result', {...failed, isError: true});
  assert.deepEqual(history(), {edits: [], reads: []});
  await dispatch('tool_execution_end', failed);
  await dispatch('turn_end');
  const store = storage('id');
  assert.deepEqual(await store.edits.load(), []);
  assert.deepEqual(await store.reads.load(), []);
  await dispatch('tool_call', tool('read', ''));
  await dispatch('tool_call', tool('write', ''));
  await dispatch('tool_call', tool('write', root));
  await dispatch('tool_call', tool('write', 'file://%'));
  const event = tool('write', 'discard');
  await dispatch('tool_call', event);
  await dispatch('tool_execution_end', event);
  await dispatch('tool_result', event);
  assert.deepEqual(history()?.edits, []);

  for (const [i, data] of [
    'a\0',
    'x'.repeat(1_048_577),
    '\n'.repeat(12_001),
    Buffer.from([255]),
  ].entries()) {
    await change(String(i), data);
    assert.equal(history()?.edits.at(-1)?.counts, undefined);
  }

  assert.equal(history()?.edits.length, 4);
  changes.configure({edits: false, reads: false});
  assert.deepEqual(history(), {edits: [], reads: []});
  changes.configure({reads: false});
  await changes.clear(ctx);
});

test('filters invalid saved entries, recovers interrupted saves, and warns once per session on storage errors', async t => {
  const {root, ctx, history, dispatch, changes, change, notify, tool} = await fixture(t);
  const store = storage('id');
  await store.reads.save(['relative', '/project/z', '/project/b', root]);

  await store.edits.save([
    {path: 'relative', kind: 'A'},
    {path: '/project/old', kind: 'invalid' as 'A'},
    {path: '/project/a', kind: 'M', counts: {added: -1.5, removed: 0}},
  ]);

  await store.original('/project/a', 'saved');
  await dispatch('resources_discover');
  assert.deepEqual(history()?.edits, []);
  assert.equal(history()?.reads.length, 2);
  await change('a', 'now');
  assert.equal(history()?.edits[0]?.kind, 'M');
  await store.edits.clear();
  await change('a', 'again');
  assert.equal(notify.mock.callCount(), 1);
  const dir = path.join(root, 'session', 'pi-ui-sidebar');
  await chmod(dir, 0o755);
  await dispatch('resources_discover');
  await change('b', 'x');
  await dispatch('tool_result', tool('read', 'b'));
  await dispatch('session_shutdown');
  await changes.clear(ctx);
  assert.equal(notify.mock.callCount(), 2);
  await rm(dir, {recursive: true});
  await mkdir(dir, {mode: 0o700});
});
