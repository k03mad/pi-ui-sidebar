import assert from 'node:assert/strict';
import {chmod, mkdir, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';

import {storage} from '../../app/lib/storage.ts';
import {setup} from '../helpers.ts';

test('saves indexes separately, preserves the first original and clears only the selected section', async t => {
  await setup(t);
  const store = storage('session');
  assert.deepEqual(await store.edits.load(), []);
  await store.edits.save([{kind: 'A', path: 'x'}]);
  await store.reads.save(['y']);
  const saved = await store.original('src/x', 'before');
  assert.equal(await store.original('src/x'), saved);
  await assert.rejects(store.original('src/x', 'after'), {code: 'EEXIST'});
  assert.equal(await readFile(saved, 'utf8'), 'before');
  await store.reads.clear();
  assert.deepEqual(await store.edits.load(), [{kind: 'A', path: 'x'}]);
  await rm(saved);
  await mkdir(saved);
  await assert.rejects(store.original('src/x'), /Invalid original/u);
  await store.edits.clear();
  await assert.rejects(store.original('src/x'), {code: 'ENOENT'});
});

test('rejects shared folders and invalid indexes, removes failed staging files', async t => {
  const root = await setup(t);
  const dir = path.join(root, 'session', 'pi-ui-sidebar');
  const file = path.join(dir, 'reads.json');
  const store = storage('test');
  await store.reads.save(['good']);
  await writeFile(file, '{}');
  await assert.rejects(store.reads.load(), /Invalid sidebar index/u);
  await rm(file);
  await mkdir(file);
  await assert.rejects(store.reads.load(), /Invalid sidebar index/u);
  await assert.rejects(store.reads.save([]));
  assert.deepEqual(await readdir(dir), ['reads.json']);
  await chmod(dir, 0o755);
  await assert.rejects(store.reads.save([]), /Unsafe/u);
});

test('falls back to separate session folders for unsafe ids outside managed mode', async t => {
  const root = await setup(t);
  delete process.env['PI_SESSION_TEMP'];
  const tmp = t.mock.method(os, 'tmpdir', () => root);
  syncBuiltinESMExports();

  t.after(() => {
    tmp.mock.restore();
    syncBuiltinESMExports();
  });

  const first = storage('../bad');
  await first.reads.save(['a']);
  assert.deepEqual(await first.reads.load(), ['a']);
  assert.deepEqual(await storage('second').reads.load(), []);
  assert.deepEqual(await readdir(root), ['pi-ui-sidebar']);
  tmp.mock.mockImplementation(() => path.join(root, 'missing', 'nested'));
  await assert.rejects(storage('third').reads.save([]), {code: 'ENOENT'});
});
