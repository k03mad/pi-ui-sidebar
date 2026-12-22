import {
  type Component,
  getPngDimensions,
  type ScrollView,
  stripTerminalSequences,
  type TUI,
} from '@earendil-works/pi-tui';

import type {Panel} from './panel.ts';

const kitty = '\u001B_G';
const end = '\u001B\\';

interface Box {
  component: Component;
  children: Box[];
  rect: {x: number; y: number; width: number; height: number};
  scrollView?: ScrollView;
  scrollContentLines?: readonly string[];
}

const transcript = (box: Box): Box | undefined => {
  if (box.scrollView?.primary) {
    return box;
  }

  for (const child of box.children ?? []) {
    const found = transcript(child);

    if (found) {
      return found;
    }
  }

  return undefined;
};

// match Pi's PNG transmissions only, keeping the image id and all payload chunks intact
const crop = (line: string, hidden: number, height: number): string => {
  const start = line.indexOf(kitty);
  const separator = line.indexOf(';', start);
  const header = line.slice(start + kitty.length, separator);
  const match = /^a=T,f=100,q=2,C=1,c=\d+,r=(\d+),i=\d+(,m=1)?$/u.exec(header);
  const rows = Number(match?.[1]);

  if (!match || rows <= hidden) {
    return '';
  }

  // the first 32 base64 characters include the PNG width and height
  const png = getPngDimensions(line.slice(separator + 1, separator + 33));
  const last = match[2] ? line.lastIndexOf(`${kitty}m=0;`) : start;
  const stop = line.indexOf(end, last);

  if (!png?.heightPx || last < start || stop <= separator) {
    return '';
  }

  const visible = Math.min(rows - hidden, height);
  const y = Math.floor((png.heightPx * hidden) / rows);
  const bottom = Math.ceil((png.heightPx * (hidden + visible)) / rows);
  const controls = header.replace(`,r=${rows},`, ',');
  return `${kitty}${controls},y=${y},h=${bottom - y},r=${visible}${line.slice(separator, stop + end.length)}`;
};

// Pi only restores images starting above the viewport for full-width scroll views
const restoreTop = (frame: string[], box: Box): void => {
  const {rect, scrollContentLines: lines, scrollView} = box;
  const top = scrollView?.scrollTop;
  const first = frame[rect.y];

  if (!lines || !top || rect.x !== 0 || rect.height <= 0 || !first || first.includes(kitty)) {
    return;
  }

  // Pi fits previews into a square; bound the scan even for long runs of blank lines
  const from = Math.max(0, top - rect.width);

  for (let row = top - 1; row >= from; row--) {
    const line = lines[row] ?? '';

    if (line.includes(kitty)) {
      frame[rect.y] = crop(line, top - row, rect.height) + first;
      return;
    }

    if (stripTerminalSequences(line).trim()) {
      return;
    }
  }
};

type Paint = (lines: string[], layout: {root: Box}, width: number) => string[];

export const restoreImages = (
  screen: TUI,
  split: Component,
  scroll: ScrollView,
  getPanel: () => Panel | undefined,
): (() => void) | undefined => {
  // the last pass before overlays that receives the current frame's layout
  const host = screen as TUI & {compositeScrollToEndIndicator?: Paint};
  const original = host.compositeScrollToEndIndicator;

  if (typeof original !== 'function') {
    return undefined;
  }

  const paint: Paint = (lines, layout, width) => {
    const chat = layout?.root?.component === split && transcript(layout.root);
    const panel = chat && chat.rect?.width < width && getPanel();

    if (chat && panel) {
      restoreTop(lines, chat);

      // Pi leaves the sidebar cells space-padded on Kitty image rows
      const padding = ' '.repeat(panel.width);

      for (const [row, line] of lines.entries()) {
        if (line.includes(kitty) && line.endsWith(padding)) {
          const text = panel.body[scroll.scrollTop + row];
          lines[row] = text ? line.slice(0, -panel.width) + text : line;
        }
      }
    }

    return original.call(host, lines, layout, width);
  };

  host.compositeScrollToEndIndicator = paint;

  return () => {
    if (host.compositeScrollToEndIndicator === paint) {
      host.compositeScrollToEndIndicator = original;
    }
  };
};
