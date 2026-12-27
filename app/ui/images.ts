import {
  type Component,
  getPngDimensions,
  sliceByColumn,
  stripTerminalSequences,
  type TuiAltScreen,
} from '@earendil-works/pi-tui';
import type {LayoutBox as Box, LayoutFrame} from '@earendil-works/pi-tui/dist/layout.js';

const kitty = '\u001B_G';
const end = '\u001B\\';

const transcript = (box: Box): Box | undefined => {
  if (box.scrollView?.primary) {
    return box;
  }

  for (const child of box.children) {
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

  if (!lines || !top || rect.height <= 0 || !first || first.includes(kitty)) {
    return;
  }

  // Pi fits previews into a square; bound the scan even for long runs of blank lines
  const from = Math.max(0, top - rect.width);

  for (let row = top - 1; row >= from; row--) {
    const line = lines[row] ?? '';

    if (line.includes(kitty)) {
      const image = crop(line, top - row, rect.height);

      if (image) {
        // keep the image anchored to the chat, after the session column
        frame[rect.y] =
          rect.x === 0
            ? image + first
            : sliceByColumn(first, 0, rect.x, true) +
              image +
              sliceByColumn(first, rect.x, first.length, true);
      }

      return;
    }

    if (stripTerminalSequences(line).trim()) {
      return;
    }
  }
};

type Paint = (lines: string[], layout: LayoutFrame, width: number) => string[];

export const restoreImages = (
  screen: TuiAltScreen,
  split: Component,
  panelWidth: number,
  rowAt: (row: number) => string,
): (() => void) => {
  // the last pass before overlays that receives the current frame's layout
  const original: Paint = screen['compositeScrollToEndIndicator'];

  const paint: Paint = (lines, layout, width) => {
    const chat = layout.root.component === split && transcript(layout.root);

    if (chat && chat.rect.width < width) {
      restoreTop(lines, chat);

      if (chat.rect.x + chat.rect.width === width) {
        return original.call(screen, lines, layout, width);
      }

      // Pi leaves the sidebar cells space-padded on Kitty image rows
      const padding = ' '.repeat(panelWidth);

      for (const [row, line] of lines.entries()) {
        if (line.includes(kitty) && line.endsWith(padding)) {
          lines[row] = line.slice(0, -panelWidth) + rowAt(row);
        }
      }
    }

    return original.call(screen, lines, layout, width);
  };

  screen['compositeScrollToEndIndicator'] = paint;

  return () => {
    if (screen['compositeScrollToEndIndicator'] === paint) {
      screen['compositeScrollToEndIndicator'] = original;
    }
  };
};
