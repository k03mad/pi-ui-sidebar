import type {Theme} from '@earendil-works/pi-coding-agent';
import {
  type Component,
  HStack,
  ScrollView,
  sliceByColumn,
  truncateToWidth,
  type TUI,
  type TuiMouseEventResult,
  VStack,
} from '@earendil-works/pi-tui';

import {columnWidth, panelWidth, type Slide} from './slide.ts';

export interface Column {
  side: Component;
  motion: Slide;
  rowAt: (row: number) => string;
}

const noop = (): void => {
  // no cached content to invalidate
};

export const column = (
  screen: TUI,
  theme: Theme,
  edge: 'left' | 'right',
  createMotion: (scroll: ScrollView) => Slide,
  body: Component,
  getKeys?: () => string[] | undefined,
): Column => {
  const scroll = new (class extends ScrollView {
    private keys: string[] = [];

    public override updateLayout(content: number, viewport: number, redraw: () => void): void {
      // keep the first visible path in place when new files appear above it
      const top = this.scrollTop;
      super.updateLayout(content, viewport, redraw);
      const keys = getKeys?.();

      if (!keys || keys === this.keys) {
        return;
      }

      const anchor = top > 0 && this.keys[top];
      this.keys = keys;
      const index = anchor ? keys.indexOf(anchor) : -1;

      if (index >= 0) {
        this.scrollTo(index);
      }
    }
  })(body, {
    scrollbar: 'auto',
    overscroll: 'contain',
    scrollbarTrackStyle: (text): string => theme.fg('borderMuted', text),
    scrollbarThumbStyle: (text): string => theme.fg('accent', text),
  });

  // keep the gap outside the selectable scroll view
  const gap: Component = {
    invalidate: noop,
    render: () => [],
    handleMouse: event =>
      event.type === 'press' && event.button === 'left' ? {handled: true} : undefined,
  };

  const motion = createMotion(scroll);
  const left = edge === 'left';

  const rowAt = (row: number): string => {
    const text = body.render(panelWidth)[scroll.scrollTop + row] ?? '';
    const {offset} = motion;

    if (left) {
      return sliceByColumn(text, offset, panelWidth - offset, true);
    }

    return ' '.repeat(offset) + truncateToWidth(text, panelWidth - offset, '', true);
  };

  // slide just the visible rows so the chat only reflows once per transition
  const preview: Component = {
    invalidate: noop,
    render: () => Array.from({length: screen.terminal.rows}, (_, row) => rowAt(row)),
  };

  const spacer = {component: gap, basis: columnWidth - panelWidth, shrink: 0};

  const content = [
    {component: preview, basis: 0, grow: 1, visible: (): boolean => motion.offset > 0},
    {component: scroll, basis: 0, grow: 1, visible: (): boolean => motion.offset === 0},
  ];

  const side: Component = new HStack(left ? [...content, spacer] : [spacer, ...content]);
  side.render = (): string[] => [];

  // Pi forwards leftover wheel motion to the chat even with overscroll: contain
  side.handleMouse = (event): TuiMouseEventResult | undefined => {
    if (event.type !== 'wheel') {
      return;
    }

    scroll.scrollBy(event.wheelDelta ?? 0);
    return {handled: true, render: false};
  };

  return {side, motion, rowAt};
};

export const splitLayout = (original: VStack, left: Column, right: Column): HStack => {
  // HStack measures even stretched children. Skip redundant renders
  const chat = new VStack([{component: original, basis: 0, grow: 1}]);
  chat.render = (): string[] => [];
  const split = new HStack();

  const add = ({side, motion}: Column): void => {
    split.addChild(side, {
      basis: columnWidth,
      shrink: 0,
      visible: ({width}) => motion.visible(width),
    });
  };

  add(left);
  split.addChild(chat, {basis: 0, grow: 1});
  add(right);
  split.render = (width): string[] => original.render(width);
  return split;
};
