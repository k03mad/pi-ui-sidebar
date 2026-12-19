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

export interface Panel {
  files: Change[];
  width: number;
  height: number;
  header: string[];
  body: string[];
  keys: string[];
  diffAt: (x: number, index: number) => string | undefined;
}

const plain = (s: string): string =>
  stripTerminalSequences(s).replaceAll(/[\p{Cc}\u2028-\u202E\u2066-\u2069]/gu, ' ');

const tail = (text: string, width: number, separator?: string): string => {
  const size = visibleWidth(text);

  if (size <= width) {
    return text;
  }

  const prefix = separator ? '...' : '…';
  const room = width - prefix.length;
  const suffix = sliceByColumn(text, size - room, room, true);
  const start = separator ? suffix.indexOf(separator) : 0;

  return prefix + suffix.slice(Math.max(0, start));
};

export const panel = (files: Change[], theme: Theme, width: number, height: number): Panel => {
  // reserve the last cell for the scrollbar
  const end = width - 1;
  const home = homedir();
  const fg = theme.fg.bind(theme);
  const {hyperlinks} = getCapabilities();

  const link = (label: string, path: string): string =>
    hyperlinks && label ? hyperlink(label, pathToFileURL(path).href) : label;

  const counts = (a: number, d: number): string =>
    `${fg('success', `+${a}`)} ${fg('error', `−${d}`)}`;

  const row = (label: string, right = '', start = end - visibleWidth(right)): string => {
    if (!right || start <= 1) {
      return `${truncateToWidth(right || label, end, '…', true)} `;
    }

    return `${truncateToWidth(label, start - 1, '…', true)} ${right} `;
  };

  const body: string[] = [];
  const keys: string[] = [];
  const starts: number[] = [];
  let added = 0;
  let removed = 0;
  let hasCounts = false;

  for (const [folder, group] of Map.groupBy(files, file => paths.dirname(file.path))) {
    const short =
      folder === home || folder.startsWith(home + paths.sep)
        ? `~${folder.slice(home.length)}`
        : folder;

    keys.push(folder + paths.sep);
    body.push(row(fg('dim', link(tail(plain(short), end, paths.sep), folder))));

    for (const {path, kind, counts: stats} of group) {
      const right = stats ? counts(stats.added, stats.removed) : fg('dim', '—');
      const start = end - visibleWidth(right);

      if (stats) {
        hasCounts = true;
        added += stats.added;
        removed += stats.removed;

        if (start > 1) {
          starts[body.length] = start;
        }
      }

      const name = tail(plain(paths.basename(path)), Math.max(2, start - 3));
      const status = fg(kind === 'A' ? 'success' : 'warning', kind);
      keys.push(path);
      body.push(row(`${status} ${link(name, path)}`, right, start));
    }
  }

  const title = theme.bold(fg('warning', `Changes ${files.length}`));
  const header = [row(title, hasCounts ? counts(added, removed) : '')];
  const blank = ' '.repeat(width);

  while (body.length < height - 1) {
    body.push(blank);
  }

  const diffAt = (x: number, index: number): string | undefined =>
    x >= (starts[index] ?? end) && x < end ? keys[index] : undefined;

  return {files, width, height, header, body, keys, diffAt};
};
