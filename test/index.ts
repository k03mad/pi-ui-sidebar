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
  stripTerminalSequences,
  type Terminal,
  TuiAltScreen,
  TuiMainScreen,
} from '@earendil-works/pi-tui';
import {renderLayoutFrame} from '@earendil-works/pi-tui/dist/layout.js';

import sidebar from '../app/index.ts';
import {storage} from '../app/lib/storage.ts';

import {focusEditor, setup, theme} from './helpers.ts';

const setupExtension = async (
  t: TestContext,
  on = t.mock.fn(),
  notify = t.mock.fn(),
  setWidget = t.mock.fn(),
): Promise<{
  on: typeof on;
  notify: typeof notify;
  setWidget: typeof setWidget;
  ctx: object;
  dispatch: (name: string, mode?: string) => Promise<void>;
  config: string;
}> => {
  const root = await setup(t);

  sidebar({on} as unknown as ExtensionAPI);

  const ctx = {
    mode: 'tui',
    ui: {notify, setWidget},
    sessionManager: {
      getSessionId: (): string => 'sid',
      getCwd: (): string => '/project',
      getSessionFile: (): string => '/sessions/current.jsonl',
      getCustomSessionDir: (): string => path.join(root, 'sessions'),
    },
  };

  const dispatch = (name: string, mode = 'tui'): Promise<void> =>
    on.mock.calls.find(c => c.arguments[0] === name)?.arguments[1]({}, {...ctx, mode});

  const config = path.join(root, 'ext-config.json');

  return {on, notify, setWidget, ctx, dispatch, config};
};

test('does not mount the sidebar outside the TUI', async t => {
  const {setWidget, dispatch} = await setupExtension(t);

  await dispatch('session_start', 'rpc');

  assert.equal(setWidget.mock.callCount(), 0);
});

test('warns on malformed configuration', async t => {
  const {notify, dispatch, config} = await setupExtension(t);
  await writeFile(config, '{');

  await dispatch('session_start');

  assert.equal(notify.mock.callCount(), 1);
});

const openSidebar = async (
  t: TestContext,
  request = t.mock.fn<() => void>(),
): Promise<
  Awaited<ReturnType<typeof setupExtension>> & {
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
  const {on, notify, setWidget, ctx, dispatch, config} = await setupExtension(t);
  await writeFile(config, '{"ui-sidebar":{"marker":"+"}}');
  await dispatch('session_start');
  const create = setWidget.mock.calls[0]?.arguments[1];
  const original = new VStack([new ScrollView(new Container(), {primary: true})]);
  const terminal = {rows: 16, columns: 120} as Terminal;
  const screen = new TuiAltScreen(terminal);

  screen.requestRender = request;
  screen.setLayoutRoot(original);
  const widget = create(screen, theme);

  const split = screen['layoutRoot'];

  assert.ok(split instanceof HStack);

  const [, chat, side] = split.children;

  assert.ok(side instanceof HStack);

  const [gap, , scroll] = side.children;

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
    ctx,
    notify,
    config,
    on,
    setWidget,
    terminal,
  };
};

test('keeps the split hidden until right opens it with enough space', async t => {
  const {widget, screen, original, split, chat, side, gap, visible, dispatch, request} =
    await openSidebar(t);

  t.after(() => widget.dispose());
  focusEditor(screen);

  assert.deepEqual(widget.render(), []);

  widget.invalidate();

  assert.deepEqual(chat?.render(40), []);
  assert.deepEqual(split.render(120), []);
  assert.deepEqual(side.render(30), []);
  assert.deepEqual(gap?.render(2), []);

  gap?.invalidate();

  assert.equal(visible(120), false);

  await dispatch('resources_discover');

  assert.equal(visible(120), false);

  screen['handleTerminalInput']('\u001B[C');

  assert.equal(visible(120), true);
  assert.equal(visible(34), true);
  assert.equal(visible(33), false);

  const layout = renderLayoutFrame(split, 120, 16, request);

  assert.deepEqual(screen['compositeScrollToEndIndicator'](['row'], layout, 120), ['row']);

  widget.dispose();

  assert.equal(screen['layoutRoot'], original);
});

test('slides in on right and scrolls files through the last terminal row', async t => {
  const {screen, split, scroll, dispatch, request, widget} = await openSidebar(t);
  t.after(() => widget.dispose());
  t.mock.timers.enable({apis: ['Date', 'setInterval']});
  focusEditor(screen);

  const frame = (): string[] =>
    renderLayoutFrame(split, 120, 16, request).lines.map(stripTerminalSequences);

  await dispatch('resources_discover');
  assert.equal(frame()[0]?.includes('Edits'), false);

  screen['handleTerminalInput']('\u001B[C');
  t.mock.timers.tick(64);
  const moving = frame()[0]?.indexOf('Edits') ?? -1;
  t.mock.timers.tick(180);
  const opened = frame();

  assert.ok(moving > 88);
  assert.equal(opened[0]?.indexOf('Edits'), 88);
  assert.equal(scroll.viewportHeight, 16);

  scroll.scrollToEnd();
  const bottom = frame();

  assert.match(bottom.at(-1) ?? '', /\+r9/u);
});

test('toggles with right and keeps new files hidden until the next press', async t => {
  const {screen, split, dispatch, request, store, widget} = await openSidebar(t);
  t.after(() => widget.dispose());
  t.mock.timers.enable({apis: ['Date', 'setInterval']});
  focusEditor(screen);

  const frame = (): ReturnType<typeof renderLayoutFrame> =>
    renderLayoutFrame(split, 120, 16, request);

  await dispatch('resources_discover');
  frame();
  t.mock.timers.tick(200);
  assert.equal(frame().root.children[0]?.rect.width, 120);

  screen['handleTerminalInput']('\u001B[C');
  t.mock.timers.tick(64);
  const opening = frame();
  assert.equal(opening.root.children[0]?.rect.width, 86);
  assert.ok(stripTerminalSequences(opening.lines[0] ?? '').indexOf('Edits') > 88);
  t.mock.timers.tick(200);
  assert.match(frame().lines.join('\n'), /\+r0/u);

  screen['handleTerminalInput']('\u001B[C');
  t.mock.timers.tick(48);
  const closing = frame();
  assert.equal(closing.root.children[0]?.rect.width, 86);
  assert.ok(stripTerminalSequences(closing.lines[0] ?? '').indexOf('Edits') > 88);
  t.mock.timers.tick(200);
  await store.reads.save(['/project/new.ts']);
  await dispatch('resources_discover');
  assert.equal(frame().root.children[0]?.rect.width, 120);

  screen['handleTerminalInput']('\u001B[C');
  t.mock.timers.tick(64);
  const reopened = frame();
  assert.equal(reopened.root.children[0]?.rect.width, 86);
  assert.ok(stripTerminalSequences(reopened.lines[0] ?? '').indexOf('Edits') > 88);
  t.mock.timers.tick(200);
  assert.match(frame().lines.join('\n'), /new\.ts/u);
});

test('right opens the file panel when no files are tracked', async t => {
  const {screen, split, request, widget} = await openSidebar(t);
  t.after(() => widget.dispose());
  t.mock.timers.enable({apis: ['Date', 'setInterval']});
  focusEditor(screen);

  const frame = (): ReturnType<typeof renderLayoutFrame> =>
    renderLayoutFrame(split, 120, 16, request);

  assert.equal(frame().root.children[0]?.rect.width, 120);

  screen['handleTerminalInput']('\u001B[C');
  t.mock.timers.tick(200);
  assert.equal(frame().root.children[0]?.rect.width, 86);
  assert.equal(stripTerminalSequences(frame().lines.join('\n')).includes('Edits'), false);

  screen['handleTerminalInput']('\u001B[C');
  t.mock.timers.tick(200);
  assert.equal(frame().root.children[0]?.rect.width, 120);
});

test('keeps navigation keys out of editor history while the sessions list is loading', async t => {
  const {screen, widget} = await openSidebar(t);
  t.after(() => widget.dispose());
  const editor = focusEditor(screen);
  const input = t.mock.method(editor, 'handleInput');
  screen['handleTerminalInput']('\u001B[D');

  screen['handleTerminalInput']('\u001B[B');
  screen['handleTerminalInput']('\r');

  assert.equal(input.mock.callCount(), 0);
});

test('left opens sessions without any tracked files and slides back out', async t => {
  const {screen, split, request, widget} = await openSidebar(t);
  t.after(() => widget.dispose());
  t.mock.timers.enable({apis: ['Date', 'setInterval']});
  focusEditor(screen);

  const frame = (): string[] =>
    renderLayoutFrame(split, 120, 16, request).lines.map(stripTerminalSequences);

  assert.equal(frame()[0]?.includes('Sessions'), false);

  screen['handleTerminalInput']('\u001B[D');
  t.mock.timers.tick(96);
  const partial = frame()[0]?.trim() ?? '';
  assert.ok(partial.length > 0 && partial !== 'Sessions' && 'Sessions'.endsWith(partial));
  t.mock.timers.tick(200);
  assert.equal(frame()[0]?.trim(), 'Sessions');
  assert.equal(frame().at(-1)?.trim(), '');

  screen['handleTerminalInput']('\u001B[D');
  t.mock.timers.tick(200);
  assert.equal(frame()[0]?.includes('Sessions'), false);
});

for (const [width, height, both] of [
  [34, 10, false],
  [67, 16, false],
  [68, 1, true],
  [123, 30, true],
] as const) {
  test(`shows ${both ? 'both panels' : 'sessions instead of files'} at ${width} × ${height}`, async t => {
    const {screen, split, dispatch, request, widget} = await openSidebar(t);
    t.after(() => widget.dispose());
    t.mock.timers.enable({apis: ['Date', 'setInterval']});
    t.mock.property(screen.terminal, 'columns', width);
    t.mock.property(screen.terminal, 'rows', height);
    focusEditor(screen);
    await dispatch('resources_discover');

    const frame = (): ReturnType<typeof renderLayoutFrame> =>
      renderLayoutFrame(split, width, height, request);

    screen['handleTerminalInput']('\u001B[C');
    t.mock.timers.tick(200);
    assert.match(frame().lines[0] ?? '', /Edits/u);

    screen['handleTerminalInput']('\u001B[D');
    t.mock.timers.tick(200);
    const opened = frame();

    assert.match(opened.lines[0] ?? '', /Sessions/u);
    assert.equal(opened.lines[0]?.includes('Edits'), both);

    screen['handleTerminalInput']('\u001B[D');
    t.mock.timers.tick(200);
    frame();
    t.mock.timers.tick(200);
    assert.match(frame().lines[0] ?? '', /Edits/u);
  });
}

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

test('clears only edits from the edits header', async t => {
  const {widget, scroll, body, store, mouse, dispatch, request} = await openSidebar(t);

  await dispatch('resources_discover');
  const rows = body.render(32);
  scroll.updateLayout(rows.length, 16, t.mock.fn());
  const redraws = request.mock.callCount();

  assert.ok(mouse(body, 'click', 6, 0));

  await t.waitFor(() => assert.ok(request.mock.callCount() > redraws));

  const reads = await store.reads.load();
  assert.deepEqual(await store.edits.load(), []);
  assert.equal(reads.length, 25);

  widget.dispose();
});

test('restores the original layout on shutdown', async t => {
  const {widget, screen, original, ctx, on, setWidget} = await openSidebar(t);

  for (const call of on.mock.calls.filter(item => item.arguments[0] === 'session_shutdown')) {
    await call.arguments[1]({}, ctx);
  }

  assert.deepEqual(setWidget.mock.calls.at(-1)?.arguments, ['pi-ui-sidebar', undefined]);

  widget.dispose();

  assert.equal(screen['layoutRoot'], original);
});

test('leaves the main screen layout alone', async t => {
  const {dispatch, setWidget} = await setupExtension(t);
  await dispatch('session_start');
  const screen = new TuiMainScreen({rows: 16, columns: 120} as Terminal);

  const widget = setWidget.mock.calls[0]?.arguments[1](screen, theme);
  widget.dispose();

  assert.deepEqual(screen.children, []);
});
