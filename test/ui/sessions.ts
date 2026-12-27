import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import {test, type TestContext} from 'node:test';

import {type ExtensionAPI, type SessionInfo, SessionManager} from '@earendil-works/pi-coding-agent';
import {
  ScrollView,
  stripTerminalSequences,
  type TuiMouseEvent,
  visibleWidth,
} from '@earendil-works/pi-tui';

import {sessions} from '../../app/ui/sessions.ts';
import {setup, theme} from '../helpers.ts';

const now = 1_800_000_000_000;

const fixture = async (
  t: TestContext,
  sendUserMessage = t.mock.fn(),
  redraw = t.mock.fn(),
): Promise<{
  browser: ReturnType<typeof sessions>;
  click: (y: number, type?: string) => unknown;
  sendUserMessage: typeof sendUserMessage;
  redraw: typeof redraw;
  root: string;
}> => {
  const root = await setup(t);
  t.mock.timers.enable({apis: ['Date'], now});
  const manager = SessionManager.create('/one/shop', root);
  const pi = {registerCommand: t.mock.fn(), sendUserMessage} as unknown as ExtensionAPI;
  const browser = sessions(manager, theme, redraw, pi);
  t.after(() => browser.dispose());

  const click = (y: number, type = 'click'): unknown =>
    browser.handleMouse?.({type, y, x: 4, button: 'left'} as TuiMouseEvent);

  const current = manager.getSessionFile();
  assert.ok(current);

  for (const [file, cwd, age, title] of [
    [current, '/one/shop', 0, 'Current'],
    [path.join(root, 'second.jsonl'), '/one/shop', 90, 'Fix\n\u001B[31mthe cart'],
    [path.join(root, 'third.jsonl'), '/two/shop', 3600, 'Review prices'],
    [path.join(root, 'fourth.jsonl'), '/docs', 86_400, 'Create docs'],
  ] as const) {
    const data = [
      {type: 'session', id: file, version: 3, cwd},
      {type: 'message', message: {role: 'user', content: 'prompt', timestamp: now - age * 1000}},
      {type: 'session_info', name: title},
    ];

    await writeFile(file, data.map(row => JSON.stringify(row)).join('\n'));
  }

  return {browser, click, sendUserMessage, redraw, root};
};

test('opens recent folders and shows the age of a folder inactive for a full day', async t => {
  const {browser} = await fixture(t);

  await browser.open();
  const rows = browser.render(32);

  assert.deepEqual(
    rows.map(row => row.replaceAll(/ +/gu, ' ').trim()),
    [
      'Sessions',
      '▾ /one/shop',
      '● Current now',
      'Fix the cart 1m',
      '▾ /two/shop',
      'Review prices 1h',
      '▸ docs 1d',
    ],
  );

  assert.ok(rows.every(row => visibleWidth(row) <= 32));
});

test('clicks expand and collapse folders without switching the session', async t => {
  const {browser, click, sendUserMessage} = await fixture(t);
  await browser.open();
  browser.render(32);

  click(4);
  assert.match(browser.render(32)[4] ?? '', /▸ \/two\/shop/u);
  assert.match(browser.render(32)[5] ?? '', /▸ docs +1d/u);
  click(4);

  assert.match(browser.render(32)[5] ?? '', /Review prices +1h/u);
  assert.equal(sendUserMessage.mock.callCount(), 0);
});

test('keeps the current project open even when its sessions are old', async t => {
  const {browser} = await fixture(t);
  t.mock.timers.tick(2 * 86_400_000);

  await browser.open();
  const rows = browser.render(32);

  assert.match(rows[1] ?? '', /▾ \/one\/shop/u);
  assert.match(rows[2] ?? '', /● Current +2d/u);
  assert.match(rows[4] ?? '', /▸ \/two\/shop +2d/u);
});

test('remembers a manual expansion of an older project when reopening the sidebar', async t => {
  const {browser, click} = await fixture(t);
  await browser.open();
  browser.render(32);

  click(6);
  await browser.open();

  assert.match(browser.render(32)[7] ?? '', /Create docs +1d/u);
});

const addTasks = async (root: string): Promise<void> => {
  for (const id of [1, 2, 3, 4]) {
    const header = {
      type: 'session',
      id: `s${id}`,
      version: 3,
      cwd: '/one/shop',
      timestamp: new Date(now + id * 1000),
    };

    const name = {type: 'session_info', name: `Task ${id}`};

    await writeFile(
      path.join(root, `s${id}.jsonl`),
      `${JSON.stringify(header)}\n${JSON.stringify(name)}\n`,
    );
  }
};

test('shows the latest three plus the current session and expands the exact remaining count', async t => {
  const {browser, click, root, sendUserMessage} = await fixture(t);
  await addTasks(root);
  await browser.open();
  const rows = browser.render(32);

  assert.deepEqual(
    rows.slice(2, 7).map(row => row.trim().replaceAll(/ +/gu, ' ')),
    ['Task 4 now', 'Task 3 now', 'Task 2 now', '● Current now', 'Show 2 more'],
  );

  click(6);
  const full = browser.render(32);

  assert.match(full[5] ?? '', /Task 1/u);
  assert.match(full[7] ?? '', /Fix the cart/u);
  assert.doesNotMatch(full.join('\n'), /Show/u);
  assert.equal(sendUserMessage.mock.callCount(), 0);
});

const highlighted = (rows: readonly string[]): string => {
  const selected = rows.find(row => row.startsWith('\u001B[44m'));

  return stripTerminalSequences(selected ?? '')
    .trim()
    .replaceAll(/ +/gu, ' ');
};

test('Enter on Show more selects the first newly revealed session', async t => {
  const {browser, root, sendUserMessage} = await fixture(t);
  await addTasks(root);
  await browser.open();
  const scroll = new ScrollView(browser);
  scroll.updateLayout(browser.render(32).length, 10, t.mock.fn());

  browser.navigate('down', scroll);
  assert.equal(highlighted(browser.render(32)), 'Show 2 more');
  browser.navigate('enter', scroll);

  assert.equal(highlighted(browser.render(32)), 'Task 1 now');
  assert.equal(sendUserMessage.mock.callCount(), 0);
});

test('moves from the current session to the next one and resumes it on Enter', async t => {
  const {browser, sendUserMessage} = await fixture(t);
  await browser.open();
  const scroll = new ScrollView(browser);
  scroll.updateLayout(browser.render(32).length, 10, t.mock.fn());

  browser.navigate('down', scroll);
  assert.equal(highlighted(browser.render(32)), 'Fix the cart 1m');
  assert.equal(sendUserMessage.mock.callCount(), 0);
  browser.navigate('enter', scroll);

  assert.equal(sendUserMessage.mock.callCount(), 1);
});

test('toggles a selected folder without switching sessions', async t => {
  const {browser, sendUserMessage} = await fixture(t);
  await browser.open();
  const scroll = new ScrollView(browser);
  scroll.updateLayout(browser.render(32).length, 10, t.mock.fn());

  browser.navigate('up', scroll);
  browser.navigate('enter', scroll);

  assert.equal(highlighted(browser.render(32)), '▸ /one/shop now');
  assert.doesNotMatch(browser.render(32).join('\n'), /Fix the cart/u);
  assert.equal(sendUserMessage.mock.callCount(), 0);
});

test('scrolls the selected row into view in both directions', async t => {
  const {browser} = await fixture(t);
  await browser.open();
  const scroll = new ScrollView(browser);
  scroll.updateLayout(browser.render(32).length, 3, t.mock.fn());

  browser.navigate('down', scroll);
  browser.navigate('down', scroll);
  assert.equal(scroll.scrollTop, 2);
  browser.navigate('up', scroll);
  browser.navigate('up', scroll);
  browser.navigate('up', scroll);

  assert.equal(scroll.scrollTop, 1);
  assert.equal(highlighted(browser.render(32)), '▾ /one/shop');
});

test('does not resume a stale selection after reopening the session list', async t => {
  const {browser, sendUserMessage} = await fixture(t);
  await browser.open();
  const scroll = new ScrollView(browser);
  scroll.updateLayout(browser.render(32).length, 10, t.mock.fn());
  browser.navigate('down', scroll);

  await browser.open();
  browser.navigate('enter', scroll);

  assert.equal(sendUserMessage.mock.callCount(), 0);
});

test('selects another session only on a completed click', async t => {
  const {browser, click, sendUserMessage} = await fixture(t);
  await browser.open();
  browser.render(32);

  assert.equal(click(2), undefined);
  assert.equal(click(3, 'wheel'), undefined);
  assert.ok(click(3, 'press'));
  assert.equal(sendUserMessage.mock.callCount(), 0);
  click(3);

  assert.equal(sendUserMessage.mock.callCount(), 1);
});

test('refreshes cached folders on a later open without re-reading on every toggle', async t => {
  const {browser, root} = await fixture(t);
  await browser.open();

  await writeFile(
    path.join(root, 'new.jsonl'),
    JSON.stringify({type: 'session', id: 'new', version: 3, cwd: '/more'}),
  );

  await browser.open();
  assert.doesNotMatch(browser.render(32).join('\n'), /more/u);
  t.mock.timers.tick(31_000);
  await browser.open();

  assert.match(browser.render(32).join('\n'), /more/u);
});

test('reports an empty session directory', async t => {
  const {browser} = await fixture(t);
  t.mock.method(SessionManager, 'listAll', () => Promise.resolve([]));

  await browser.open();

  assert.match(browser.render(32).join('\n'), /No saved sessions/u);
});

test('shows an error when the list cannot be loaded', async t => {
  const {browser} = await fixture(t);
  t.mock.method(SessionManager, 'listAll', () => Promise.reject(new Error('unavailable')));

  await browser.open();

  assert.match(browser.render(32).join('\n'), /Cannot load sessions/u);
});

test('ignores late results after disposal and does not start duplicate loads', async t => {
  const {browser, redraw} = await fixture(t);
  const {promise, resolve} = Promise.withResolvers<SessionInfo[]>();
  const list = t.mock.method(SessionManager, 'listAll', () => promise);
  const first = browser.open();
  await browser.open();

  browser.dispose();
  resolve([]);
  await first;

  assert.equal(list.mock.callCount(), 1);
  assert.equal(redraw.mock.callCount(), 0);
});
