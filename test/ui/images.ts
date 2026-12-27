import assert from 'node:assert/strict';
import {test} from 'node:test';

import {HStack, ScrollView, type Terminal, Text, TuiAltScreen} from '@earendil-works/pi-tui';
import {renderLayoutFrame} from '@earendil-works/pi-tui/dist/layout.js';

import {restoreImages} from '../../app/ui/images.ts';

test('crops scrolled Kitty images without corrupting chunks and repaints padded sidebar cells', t => {
  const terminal = {rows: 1, columns: 22} as Terminal;
  const screen = new TuiAltScreen(terminal);
  const original = screen['compositeScrollToEndIndicator'];
  const view = new ScrollView(new Text('top\nmid\nend', 0, 0), {primary: true, follow: 'end'});
  const scroll = new ScrollView(new Text('ok', 0, 0));

  const split = new HStack([
    {component: view, basis: 20},
    {component: scroll, basis: 2},
  ]);

  const detach = restoreImages(screen, split, 2, row => (row === 0 ? 'ok' : '  '));

  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAAI';
  const header = '\u001B_Ga=T,f=100,q=2,C=1,c=8,r=4,i=42';
  const end = '\u001B\\';
  const image = `${header};${png}${end}`;
  const layout = renderLayoutFrame(split, 22, 1, t.mock.fn());

  const [chat] = layout.root.children;

  assert.ok(chat);

  chat.scrollContentLines = [image, ''];

  const paint = (lines = ['x  '], width = 22): string[] =>
    screen['compositeScrollToEndIndicator'](lines, layout, width);

  assert.match(paint()[0] ?? '', /i=42,y=4,h=2,r=1;.*xok$/u);
  assert.deepEqual(paint(['x  '], 20), ['x  ']);
  assert.deepEqual(paint([`${image}  `, `${image}  `]), [`${image}ok`, `${image}  `]);

  chat.scrollContentLines = [`${header},m=1;${png}${end}\u001B_Gm=0;last${end}`];

  assert.ok(paint()[0]?.includes('last'));

  for (const line of [
    image.replace('r=4', 'r=2'),
    header,
    `${header};bad${end}`,
    `${header},m=1;${png}${end}`,
    image.slice(0, -2),
    '',
  ]) {
    chat.scrollContentLines = [line];
    assert.deepEqual(paint(), ['x  ']);
  }

  chat.scrollContentLines = [image, 'text'];

  assert.deepEqual(paint(), ['x  ']);

  split.clear();
  split.addChild(scroll, {basis: 2});
  split.addChild(view, {basis: 20});
  const shifted = renderLayoutFrame(split, 22, 1, t.mock.fn());
  const shiftedChat = shifted.root.children[1];
  assert.ok(shiftedChat);
  shiftedChat.scrollContentLines = [image, ''];

  const shiftedFrame = screen['compositeScrollToEndIndicator'](['abx  '], shifted, 22);

  assert.match(shiftedFrame[0] ?? '', /^ab.*i=42,y=4,h=2,r=1;.*x {2}$/u);

  split.clear();
  split.addChild(scroll);
  const noTranscript = renderLayoutFrame(split, 22, 1, t.mock.fn());
  const padded = [`${image}  `];

  const untouched = screen['compositeScrollToEndIndicator'](padded, noTranscript, 22);

  assert.deepEqual(untouched, [`${image}  `]);

  detach();

  assert.equal(screen['compositeScrollToEndIndicator'], original);

  detach();
});
