import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import {test} from 'node:test';

import type {ExtensionAPI} from '@earendil-works/pi-coding-agent';
import {VStack, ScrollView, HStack, type Component} from '@earendil-works/pi-tui';

import sidebar from '../app/index.ts';
import {storage} from '../app/lib/storage.ts';

import {setup, theme} from './helpers.ts';

test('toggles the viewport split, preserves the scroll anchor and clears history through the header', async t => {
  const root = await setup(t);
  const on = t.mock.fn();
  const registerCommand = t.mock.fn();
  sidebar({on, registerCommand} as unknown as ExtensionAPI);
  const handler = registerCommand.mock.calls[0]?.arguments[1].handler;
  const notify = t.mock.fn();
  const setWidget = t.mock.fn();

  const ctx = {
    mode: 'tui',
    ui: {notify, setWidget},
    sessionManager: {getSessionId: (): string => 'sid'},
  };

  const dispatch = (name: string, mode = 'tui'): Promise<void> =>
    on.mock.calls.find(c => c.arguments[0] === name)?.arguments[1]({}, {...ctx, mode});

  await dispatch('session_start', 'rpc');
  await handler('on', {mode: 'rpc'});
  assert.equal(setWidget.mock.callCount(), 0);
  const config = path.join(root, 'ext-config.json');
  await writeFile(config, '{');
  await dispatch('session_start');
  assert.equal(notify.mock.callCount(), 1);
  await writeFile(config, '{"ui-sidebar":{"marker":"+"}}');
  await handler('on', ctx);
  const create = setWidget.mock.calls[0]?.arguments[1];
  const original = new VStack();

  const screen = {
    [Symbol.for('@earendil-works/pi-tui/viewport')]: true,
    layoutRoot: original as Component,
    terminal: {rows: 16},
    requestRender: t.mock.fn(),
    setLayoutRoot(next: Component): void {
      this.layoutRoot = next;
    },
    compositeScrollToEndIndicator: (lines: string[]): string[] => lines,
  };

  const widget = create(screen, theme);
  assert.deepEqual(widget.render(), []);
  widget.invalidate();
  const split = screen.layoutRoot;
  assert.ok(split instanceof HStack);
  const [chat, side] = split.children;
  assert.ok(side instanceof HStack);
  const [gap, scroll] = side.children;
  assert.ok(scroll instanceof ScrollView);
  const body = scroll.children[0];
  assert.ok(body);
  assert.deepEqual(chat?.render(40), []);
  assert.deepEqual(split.render(120), []);
  assert.deepEqual(side.render(30), []);
  assert.deepEqual(gap?.render(2), []);
  gap?.invalidate();

  const {visible} = Reflect.get(split, Symbol.for('@earendil-works/pi-tui/layout-node')).call(split)
    .entries[1];

  assert.equal(visible({width: 120, height: 20}), false);
  const store = storage('sid');
  await store.edits.save([{path: '/project/a', kind: 'A', counts: {added: 1, removed: 0}}]);
  await store.reads.save(Array.from({length: 25}, (_, i) => `/project/r${i}`));
  await dispatch('resources_discover');
  assert.equal(visible({width: 120, height: 20}), true);
  assert.equal(visible({width: 100, height: 20}), false);
  const rows = body.render(32);
  assert.equal(body.render(32), rows);
  assert.match(rows[0] ?? '', /Edits/u);
  scroll.updateLayout(rows.length, 16, t.mock.fn());
  scroll.updateLayout(rows.length, 16, t.mock.fn());
  assert.equal(scroll.scrollbarTrackStyle('x'), 'x');
  assert.equal(scroll.scrollbarThumbStyle('y'), 'y');

  const mouse = (component: Component | undefined, type: string, x = 0, y = 0): unknown =>
    component?.handleMouse?.({
      type,
      x,
      y,
      button: 'left',
      wheelDelta: component === side && y === 0 ? 2 : undefined,
    } as Parameters<NonNullable<Component['handleMouse']>>[0]);

  assert.ok(mouse(side, 'wheel', 0, 1));

  const layout = {
    root: {component: split, children: [{scrollView: {primary: true}, rect: {width: 80}}]},
  };

  assert.deepEqual(
    Reflect.apply(screen.compositeScrollToEndIndicator, screen, [['row'], layout, 120]),
    ['row'],
  );

  assert.deepEqual(mouse(gap, 'press'), {handled: true});
  assert.equal(mouse(gap, 'click'), undefined);
  assert.equal(mouse(side, 'click'), undefined);
  assert.ok(mouse(side, 'wheel'));
  assert.equal(scroll.scrollTop, 2);
  assert.equal(mouse(body, 'wheel'), undefined);
  assert.equal(mouse(body, 'click'), undefined);
  assert.ok(mouse(body, 'press', 30, 2));
  await store.original('/project/a', 'saved');
  await writeFile(config, '{"ui-sidebar":{"diffCommand":false}}');
  assert.ok(mouse(body, 'click', 30, 2));
  await t.waitFor(() => assert.match(notify.mock.calls.at(-1)?.arguments[0], /diffCommand/u));
  body.invalidate();
  body.render(32);
  scroll.updateLayout(rows.length, 16, t.mock.fn());
  assert.equal(scroll.scrollTop, 2);
  const redraws = screen.requestRender.mock.callCount();
  assert.ok(mouse(body, 'click', 6, 0));
  await t.waitFor(() => assert.ok(screen.requestRender.mock.callCount() > redraws));
  assert.deepEqual(await store.edits.load(), []);
  await handler('clear', ctx);
  assert.deepEqual(await store.reads.load(), []);
  await handler('', ctx);
  assert.deepEqual(setWidget.mock.calls.at(-1)?.arguments, ['pi-ui-sidebar', undefined]);

  for (const call of on.mock.calls.filter(item => item.arguments[0] === 'session_shutdown')) {
    await call.arguments[1]({}, ctx);
  }

  assert.deepEqual(setWidget.mock.calls.at(-1)?.arguments, ['pi-ui-sidebar', undefined]);
  widget.dispose();
  assert.equal(screen.layoutRoot, original);
  await writeFile(config, '{}');
  await handler('', ctx);
  const plain = setWidget.mock.calls.at(-1)?.arguments[1]({}, theme);
  plain.dispose();
});
