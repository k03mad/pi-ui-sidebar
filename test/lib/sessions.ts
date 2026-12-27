import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import {test, type TestContext} from 'node:test';

import {type ExtensionAPI, SessionManager} from '@earendil-works/pi-coding-agent';

import {discover, resumer} from '../../app/lib/sessions.ts';
import {setup} from '../helpers.ts';

test('loads the newest session in each folder first and orders folders by recent activity', async t => {
  const root = await setup(t);
  const manager = SessionManager.create('/one', root);
  const update = t.mock.fn();

  for (const [id, cwd, timestamp] of [
    ['old', '/one', 5],
    ['other', '/two', 10],
    ['new', '/one', 15],
  ] as const) {
    const data = [
      {type: 'session', id, version: 3, cwd},
      {type: 'message', message: {role: 'user', content: id, timestamp}},
    ];

    await writeFile(
      path.join(root, `${id}.jsonl`),
      data.map(row => JSON.stringify(row)).join('\n'),
    );
  }

  await discover(manager, new AbortController().signal, update);

  const folders = update.mock.calls.at(-1)?.arguments[0];
  assert.deepEqual([...folders.keys()], ['/one', '/two']);

  assert.deepEqual(folders.get('/one'), [
    {path: path.join(root, 'new.jsonl'), title: 'new', cwd: '/one', modified: 15},
    {path: path.join(root, 'old.jsonl'), title: 'old', cwd: '/one', modified: 5},
  ]);
});

const commands = (
  t: TestContext,
): {
  resume: (path: string) => void;
  dispatch: () => Promise<void>;
  notify: ReturnType<typeof t.mock.fn>;
  switchSession: ReturnType<typeof t.mock.fn>;
  sent: string[];
} => {
  const registerCommand = t.mock.fn();
  const notify = t.mock.fn();
  const switchSession = t.mock.fn();
  const sent: string[] = [];

  const sendUserMessage = (text: string, options: {expandPromptTemplates: boolean}): void => {
    assert.equal(options.expandPromptTemplates, true);
    sent.push(text);
  };

  const resume = resumer({registerCommand, sendUserMessage} as unknown as ExtensionAPI);

  const dispatch = (): Promise<void> => {
    const [name, command] = registerCommand.mock.calls.at(-1)?.arguments ?? [];
    assert.equal(sent.at(-1), `/${name}`);
    return command.handler('', {ui: {notify}, switchSession});
  };

  return {resume, dispatch, notify, switchSession, sent};
};

test('resumes the selected file once without sending its path as user input', async t => {
  const {resume, dispatch, switchSession, sent} = commands(t);
  const root = await setup(t);
  const file = path.join(root, 'a b.jsonl');
  await writeFile(file, '');

  resume(file);
  resume('another session');
  await dispatch();
  await dispatch();

  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.includes(file), false);

  assert.deepEqual(
    switchSession.mock.calls.map(call => call.arguments),
    [[file]],
  );
});

test('does not open a new file if a listed session has since been deleted', async t => {
  const {resume, dispatch, switchSession, notify} = commands(t);
  const root = await setup(t);

  resume(path.join(root, 'missing.jsonl'));
  await dispatch();

  assert.equal(switchSession.mock.callCount(), 0);
  assert.equal(notify.mock.callCount(), 1);
});
