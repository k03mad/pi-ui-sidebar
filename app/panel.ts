import {homedir} from 'node:os';
import paths from 'node:path';
import {pathToFileURL} from 'node:url';

import type {Theme} from '@earendil-works/pi-coding-agent';
import {
  getCapabilities,
  hyperlink,
  sliceByColumn,
  stripTerminalSequences,
  truncateToWidth,
  visibleWidth,
} from '@earendil-works/pi-tui';

import type {Change} from './changes.ts';
import type {Marker} from './config.ts';

export interface Panel {
  files: Change[];
  width: number;
  height: number;
  header: string[];
  clearX: number;
  body: string[];
  keys: string[];
  fileAtCounts: (x: number, index: number) => string | undefined;
}

const plain = (s: string): string =>
  stripTerminalSequences(s).replaceAll(/[\p{Cc}\u2028-\u202E\u2066-\u2069]/gu, ' ');

const tail = (text: string, width: number, separator?: string): string => {
  const size = visibleWidth(text);

  if (size <= width) {
    return text;
  }

  const prefix = '…';
  const room = width - prefix.length;
  const suffix = sliceByColumn(text, size - room, room, true);
  const start = separator ? suffix.indexOf(separator) : 0;

  return prefix + suffix.slice(Math.max(0, start));
};

export const panel = (
  files: Change[],
  theme: Theme,
  width: number,
  height: number,
  [regular, last]: Marker,
): Panel => {
  // reserve the last cell for the scrollbar
  const end = width - 1;
  const home = homedir();
  const fg = theme.fg.bind(theme);
  const {hyperlinks} = getCapabilities();

  const link = (label: string, path: string): string =>
    hyperlinks && label ? hyperlink(label, pathToFileURL(path).href) : label;

  let removedWidth = 0;

  for (const {counts: stats} of files) {
    if (stats?.removed) {
      removedWidth = Math.max(removedWidth, `−${stats.removed}`.length);
    }
  }

  const counts = (a: number, d: number): string => {
    const added = a ? fg('success', `+${a}`) : '';

    if (!d) {
      return a && removedWidth ? added + ' '.repeat(removedWidth + 1) : added;
    }

    const removed = `−${d}`;
    return a ? `${added} ${fg('error', removed.padStart(removedWidth))}` : fg('error', removed);
  };

  const row = (label: string, right = '', start = end - visibleWidth(right)): string => {
    if (!right || start <= 1) {
      return `${truncateToWidth(right || label, end, '…', true)} `;
    }

    return `${truncateToWidth(label, start - 1, '…', true)} ${right} `;
  };

  const body: string[] = [];
  const keys: string[] = [];
  const starts: number[] = [];

  const folders = Map.groupBy(files, file => paths.dirname(file.path));

  for (const [folder, group] of folders) {
    const short =
      folder === home || folder.startsWith(home + paths.sep)
        ? `~${folder.slice(home.length)}`
        : folder;

    keys.push(folder + paths.sep);
    body.push(row(fg('dim', link(tail(plain(short), end, paths.sep), folder))));

    for (const file of group) {
      const {path, counts: stats} = file;
      const right = stats ? counts(stats.added, stats.removed) : fg('dim', '—');
      const start = end - visibleWidth(right);

      if (stats && start > 1) {
        starts[body.length] = start;
      }

      const marker = file === group.at(-1) ? last : regular;
      const name = tail(plain(paths.basename(path)), Math.max(2, start - visibleWidth(marker) - 2));
      keys.push(path);
      body.push(row(`${fg('dim', marker)} ${link(name, path)}`, right, start));
    }
  }

  const title = theme.bold(fg('warning', 'Edits'));
  const dirs = `${folders.size} ${folders.size === 1 ? 'dir' : 'dirs'}`;
  const total = `${files.length} ${files.length === 1 ? 'file' : 'files'}`;
  const stats = fg('dim', `${dirs} • ${total}`);
  const heading = row(`${title} ${fg('dim', '×')}`, stats);
  const clearX = stripTerminalSequences(heading).indexOf('×');
  const blank = ' '.repeat(width);

  while (body.length < height - 1) {
    body.push(blank);
  }

  const fileAtCounts = (x: number, index: number): string | undefined =>
    x >= (starts[index] ?? end) && x < end ? keys[index] : undefined;

  return {files, width, height, header: [heading], clearX, body, keys, fileAtCounts};
};
