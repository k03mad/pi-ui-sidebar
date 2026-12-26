import assert from 'node:assert/strict';
import {test} from 'node:test';

import type {Component, ScrollView, TUI} from '@earendil-works/pi-tui';

import {restoreImages} from '../../app/ui/images.ts';
import type {Panel} from '../../app/ui/panel.ts';

const panel = (): Panel => ({body: ['ok'], width: 2}) as Panel;
const original = (lines: string[], _layout: object, _width: number): string[] => lines;

test('crops scrolled Kitty images without corrupting chunks and repaints padded sidebar cells', () => {
  const split = {} as Component;
  const scroll = {scrollTop: 0} as ScrollView;
  assert.equal(restoreImages({} as TUI, split, scroll, panel), undefined);
  const screen = {compositeScrollToEndIndicator: original};
  const detach = restoreImages(screen as unknown as TUI, split, scroll, panel);
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAAI';
  const header = '\u001B_Ga=T,f=100,q=2,C=1,c=8,r=4,i=42';
  const end = '\u001B\\';
  const image = `${header};${png}${end}`;

  const chat = {
    rect: {x: 0, y: 0, width: 20, height: 1},
    scrollView: {primary: true, scrollTop: 2},
    scrollContentLines: [image, ''],
  };

  const layout = {root: {component: split, children: [{}, chat]}};

  const paint = (lines = ['x  '], width = 22): string[] =>
    screen.compositeScrollToEndIndicator(lines, layout, width);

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
  detach?.();
  assert.equal(screen.compositeScrollToEndIndicator, original);
  detach?.();
});
