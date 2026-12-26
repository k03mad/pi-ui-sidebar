import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import {test, type TestContext} from 'node:test';

import type {ExtensionAPI} from '@earendil-works/pi-coding-agent';
import {
  Container,
  VStack,
  ScrollView,
  HStack,
  type Component,
  type Terminal,
  TuiAltScreen,
  TuiMainScreen,
} from '@earendil-works/pi-tui';
import {renderLayoutFrame} from '@earendil-works/pi-tui/dist/layout.js';

import sidebar from '../app/index.ts';
import {storage} from '../app/lib/storage.ts';

import {setup, theme} from './helpers.ts';

const setupCommand = async (
  t: TestContext,
  on = t.mock.fn(),
  notify = t.mock.fn(),
  setWidget = t.mock.fn(),
): Promise<{
  on: typeof on;
  handler: (args: string, ctx: object) => Promise<void>;
  notify: typeof notify;
  setWidget: typeof setWidget;
  ctx: object;
  dispatch: (name: string, mode?: string) => Promise<void>;
  config: string;
}> => {
  const root = await setup(t);

  const registerCommand = t.mock.fn();
  sidebar({on, registerCommand} as unknown as ExtensionAPI);
  const handler = registerCommand.mock.calls[0]?.arguments[1].handler;

  const ctx = {
    mode: 'tui',
    ui: {notify, setWidget},
    sessionManager: {getSessionId: (): string => 'sid'},
  };

  const dispatch = (name: string, mode = 'tui'): Promise<void> =>
    on.mock.calls.find(c => c.arguments[0] === name)?.arguments[1]({}, {...ctx, mode});

  const config = path.join(root, 'ext-config.json');

  return {on, handler, notify, setWidget, ctx, dispatch, config};
};

test('ignores the sidebar command outside the TUI', async t => {
  const {handler, setWidget, dispatch} = await setupCommand(t);
  await dispatch('session_start', 'rpc');

  await handler('on', {mode: 'rpc'});

  assert.equal(setWidget.mock.callCount(), 0);
});

test('warns on malformed configuration', async t => {
  const {notify, dispatch, config} = await setupCommand(t);
  await writeFile(config, '{');

  await dispatch('session_start');

  assert.equal(notify.mock.callCount(), 1);
});

const openSidebar = async (
  t: TestContext,
  request = t.mock.fn<() => void>(),
): Promise<
  Awaited<ReturnType<typeof setupCommand>> & {
    widget: {render: () => string[]; invalidate: () => void; dispose: () => void};
    screen: TuiAltScreen;
    original: VStack;
    split: HStack;
    chat: Component | undefined;
    side: HStack;
    gap: Component | undefined;
    scroll: ScrollView;
    body: Component;
    visible: (width: number) => boolean;
    store: ReturnType<typeof storage>;
    mouse: (component: Component | undefined, type: string, x?: number, y?: number) => unknown;
    request: typeof request;
    terminal: Terminal;
  }
> => {
  const {on, handler, notify, setWidget, ctx, dispatch, config} = await setupCommand(t);
  await writeFile(config, '{"ui-sidebar":{"marker":"+"}}');
  await handler('on', ctx);
  const create = setWidget.mock.calls[0]?.arguments[1];
  const original = new VStack([new ScrollView(new Container(), {primary: true})]);
  const terminal = {rows: 16, columns: 120} as Terminal;
  const screen = new TuiAltScreen(terminal);

  screen.requestRender = request;
  screen.setLayoutRoot(original);
  const widget = create(screen, theme);

  const split = screen['layoutRoot'];

  assert.ok(split instanceof HStack);

  const [chat, side] = split.children;

  assert.ok(side instanceof HStack);

  const [gap, scroll] = side.children;

  assert.ok(scroll instanceof ScrollView);

  const body = scroll.children[0];

  assert.ok(body);

  const visible = (width: number): boolean =>
    renderLayoutFrame(split, width, 16, request).root.children.some(box => box.component === side);

  const store = storage('sid');
  await store.edits.save([{path: '/project/a', kind: 'A', counts: {added: 1, removed: 0}}]);
  await store.reads.save(Array.from({length: 25}, (_, i) => `/project/r${i}`));

  const mouse = (component: Component | undefined, type: string, x = 0, y = 0): unknown =>
    component?.handleMouse?.({
      type,
      x,
      y,
      button: 'left',
      wheelDelta: component === side && y === 0 ? 2 : undefined,
    } as Parameters<NonNullable<Component['handleMouse']>>[0]);

  return {
    widget,
    screen,
    original,
    split,
    chat,
    side,
    gap,
    scroll,
    body,
    visible,
    store,
    mouse,
    dispatch,
    request,
    handler,
    ctx,
    notify,
    config,
    on,
    setWidget,
    terminal,
  };
};

test('shows the split only for non-empty history with enough space', async t => {
  const {widget, screen, original, split, chat, side, gap, visible, dispatch, request} =
    await openSidebar(t);

  assert.deepEqual(widget.render(), []);

  widget.invalidate();

  assert.deepEqual(chat?.render(40), []);
  assert.deepEqual(split.render(120), []);
  assert.deepEqual(side.render(30), []);
  assert.deepEqual(gap?.render(2), []);

  gap?.invalidate();

  assert.equal(visible(120), false);

  await dispatch('resources_discover');

  assert.equal(visible(120), true);
  assert.equal(visible(100), false);

  const layout = renderLayoutFrame(split, 120, 16, request);

  assert.deepEqual(screen['compositeScrollToEndIndicator'](['row'], layout, 120), ['row']);

  widget.dispose();

  assert.equal(screen['layoutRoot'], original);
});

test('routes scrolling and comparison clicks to the sidebar', async t => {
  const {widget, side, gap, scroll, body, store, mouse, dispatch, notify, config} =
    await openSidebar(t);

  await dispatch('resources_discover');

  const rows = body.render(32);

  assert.equal(body.render(32), rows);
  assert.match(rows[0] ?? '', /Edits/u);

  scroll.updateLayout(rows.length, 16, t.mock.fn());
  scroll.updateLayout(rows.length, 16, t.mock.fn());

  assert.equal(scroll.scrollbarTrackStyle('x'), 'x');
  assert.equal(scroll.scrollbarThumbStyle('y'), 'y');
  assert.ok(mouse(side, 'wheel', 0, 1));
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

  widget.dispose();
});

test('preserves the scroll anchor through a history refresh', async t => {
  const {widget, scroll, body, store, dispatch} = await openSidebar(t);
  await dispatch('resources_discover');
  const rows = body.render(32);
  scroll.updateLayout(rows.length, 16, t.mock.fn());

  const anchor = rows.findIndex(row => row.includes('r10'));

  assert.ok(anchor > 0);

  scroll.scrollTo(anchor);

  assert.equal(scroll.scrollTop, anchor);

  await store.edits.save([...(await store.edits.load()), {path: '/project/b', kind: 'A'}]);
  await dispatch('resources_discover');
  const updated = body.render(32);
  scroll.updateLayout(updated.length, 16, t.mock.fn());

  assert.equal(scroll.scrollTop, anchor + 1);
  assert.equal(updated[scroll.scrollTop], rows[anchor]);

  widget.dispose();
});

test('clears edits from the header before clearing all history', async t => {
  const {widget, scroll, body, store, mouse, dispatch, request, handler, ctx} =
    await openSidebar(t);

  await dispatch('resources_discover');
  const rows = body.render(32);
  scroll.updateLayout(rows.length, 16, t.mock.fn());
  const redraws = request.mock.callCount();

  assert.ok(mouse(body, 'click', 6, 0));

  await t.waitFor(() => assert.ok(request.mock.callCount() > redraws));

  assert.deepEqual(await store.edits.load(), []);

  await handler('clear', ctx);

  assert.deepEqual(await store.reads.load(), []);

  widget.dispose();
});

test('restores the original layout on shutdown', async t => {
  const {widget, screen, original, handler, ctx, config, on, setWidget, terminal} =
    await openSidebar(t);

  await handler('', ctx);

  assert.deepEqual(setWidget.mock.calls.at(-1)?.arguments, ['pi-ui-sidebar', undefined]);

  for (const call of on.mock.calls.filter(item => item.arguments[0] === 'session_shutdown')) {
    await call.arguments[1]({}, ctx);
  }

  assert.deepEqual(setWidget.mock.calls.at(-1)?.arguments, ['pi-ui-sidebar', undefined]);

  widget.dispose();

  assert.equal(screen['layoutRoot'], original);

  await writeFile(config, '{}');
  await handler('', ctx);
  const plain = setWidget.mock.calls.at(-1)?.arguments[1](new TuiMainScreen(terminal), theme);
  plain.dispose();
});
