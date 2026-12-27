import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';

import {Container, type Terminal, TuiAltScreen} from '@earendil-works/pi-tui';

import {slide, type Slide} from '../../app/ui/slide.ts';
import {focusEditor} from '../helpers.ts';

const left = '\u001B[D';
const right = '\u001B[C';

const setup = (
  t: TestContext,
  navigate?: (key: 'up' | 'down' | 'enter') => void,
): {
  screen: TuiAltScreen;
  motion: Slide;
  editor: ReturnType<typeof focusEditor>;
} => {
  t.mock.timers.enable({apis: ['Date', 'setInterval']});
  const terminal = {rows: 10, columns: 80, hideCursor: t.mock.fn()} as unknown as Terminal;
  const screen = new TuiAltScreen(terminal);
  screen.requestRender = t.mock.fn();
  const editor = focusEditor(screen);
  const motion = slide(screen, navigate ? 'left' : 'right', () => true, undefined, navigate);
  t.after(() => motion.dispose());

  if (!navigate) {
    screen['handleTerminalInput'](right);
  }

  motion.visible(80);
  t.mock.timers.tick(200);
  return {screen, motion, editor};
};

test('reverses a slide from its current position', t => {
  const {screen, motion} = setup(t);
  screen['handleTerminalInput'](right);
  t.mock.timers.tick(64);
  const {offset} = motion;

  screen['handleTerminalInput'](right);

  assert.ok(offset > 0);
  assert.equal(motion.offset, offset);
  t.mock.timers.tick(48);
  assert.ok(motion.offset < offset);
  t.mock.timers.tick(200);
  assert.equal(motion.offset, 0);
});

test('cancels a close immediately if right arrives before the first frame', t => {
  const {screen, motion} = setup(t);

  screen['handleTerminalInput'](right);
  screen['handleTerminalInput'](right);
  t.mock.timers.tick(200);

  assert.equal(motion.offset, 0);
  assert.equal(motion.visible(80), true);
});

test('moves the cursor instead of closing with text in the editor', t => {
  const {screen, motion, editor} = setup(t);
  editor.setText(' ');
  editor.handleInput(left);

  screen['handleTerminalInput'](right);
  t.mock.timers.tick(200);

  assert.equal(editor.getCursor().col, 1);
  assert.equal(motion.visible(80), true);
});

for (const [label, key] of [
  ['modified right arrow', '\u001B[1;5C'],
  ['key release', '\u001B[1;1:3C'],
  ['key repeat', '\u001B[1;1:2C'],
  ['escape', '\u001B'],
  ['left arrow in the file column', left],
] as const) {
  test(`ignores ${label}`, t => {
    const {screen, motion} = setup(t);

    screen['handleTerminalInput'](key);
    t.mock.timers.tick(200);

    assert.equal(motion.visible(80), true);
  });
}

test('does not close when another component has focus', t => {
  const {screen, motion} = setup(t);
  screen.setFocus(new Container());

  screen['handleTerminalInput'](right);
  t.mock.timers.tick(200);

  assert.equal(motion.visible(80), true);
});

test('leaves arrows alone while an overlay is visible', t => {
  const {screen, motion} = setup(t);
  const overlay = screen.showOverlay(new Container(), {nonCapturing: true});
  t.after(() => overlay.hide());

  screen['handleTerminalInput'](right);
  t.mock.timers.tick(200);

  assert.equal(motion.visible(80), true);
});

test('ignores right when the terminal is narrower than one sidebar', t => {
  const {screen, motion} = setup(t);
  t.mock.property(screen.terminal, 'columns', 33);
  assert.equal(motion.visible(33), false);

  screen['handleTerminalInput'](right);

  assert.equal(motion.visible(34), true);
});

test('routes arrows and Enter to the open sessions panel, including repeated arrows', t => {
  const navigate = t.mock.fn();
  const {screen} = setup(t, navigate);
  screen['handleTerminalInput'](left);

  for (const key of ['\u001B[A', '\u001B[1;1:2B', '\u001B[1;1:3B', '\r', '\u001B[13;1:2u']) {
    screen['handleTerminalInput'](key);
  }

  assert.deepEqual(
    navigate.mock.calls.map(call => call.arguments[0]),
    ['up', 'down', 'enter'],
  );
});

test('returns arrows to the editor as soon as the sessions panel starts closing', t => {
  const navigate = t.mock.fn();
  const {screen, editor} = setup(t, navigate);
  const input = t.mock.method(editor, 'handleInput');
  screen['handleTerminalInput'](left);
  t.mock.timers.tick(200);
  screen['handleTerminalInput'](left);

  screen['handleTerminalInput']('\u001B[A');

  assert.equal(input.mock.callCount(), 1);
  assert.equal(navigate.mock.callCount(), 0);
});

test('keeps Enter in the editor when typing with the sessions panel open', t => {
  const navigate = t.mock.fn();
  const {screen, editor} = setup(t, navigate);
  screen['handleTerminalInput'](left);
  editor.setText('draft');
  const input = t.mock.method(editor, 'handleInput');

  screen['handleTerminalInput']('\r');

  assert.equal(input.mock.callCount(), 1);
  assert.equal(navigate.mock.callCount(), 0);
});

test('stops animating and releases the arrow keys on disposal', t => {
  const {screen, motion, editor} = setup(t);
  const input = t.mock.method(editor, 'handleInput');
  screen['handleTerminalInput'](right);
  t.mock.timers.tick(48);
  const {offset} = motion;

  motion.dispose();
  screen['handleTerminalInput'](right);
  t.mock.timers.tick(200);

  assert.equal(motion.offset, offset);
  assert.equal(input.mock.callCount(), 1);
});
