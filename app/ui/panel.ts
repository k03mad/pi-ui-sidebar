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

import type {Change, History, Section} from '../lib/changes.ts';

export interface Panel {
  files: History;
  width: number;
  height: number;
  clearAt: (x: number, index: number) => Section | undefined;
  body: string[];
  keys: string[];
  fileAtCounts: (x: number, index: number) => string | undefined;
}

export const plain = (s: string): string =>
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
  files: History,
  theme: Theme,
  width: number,
  height: number,
  marker: string,
): Panel => {
  // reserve the last cell for the scrollbar
  const end = width - 1;
  const home = homedir();
  const fg = theme.fg.bind(theme);
  const prefix = marker ? fg('dim', plain(marker)) : '';
  const prefixWidth = visibleWidth(prefix);
  const {hyperlinks} = getCapabilities();

  const link = (label: string, path: string): string =>
    hyperlinks && label ? hyperlink(label, pathToFileURL(path).href) : label;

  let removedWidth = 0;

  for (const {counts: stats} of files.edits) {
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

  const headers = new Map<number, {x: number; section: Section}>();
  const blank = ' '.repeat(width);

  const append = (section: Section, entries: Pick<Change, 'path' | 'counts'>[]): void => {
    if (entries.length === 0) {
      return;
    }

    if (body.length > 0) {
      keys.push('gap');
      body.push(blank);
    }

    const folders = Map.groupBy(entries, file => paths.dirname(file.path));
    const title = theme.bold(fg('warning', section === 'edits' ? 'Edits' : 'Reads'));
    const dirs = `${folders.size} ${folders.size === 1 ? 'dir' : 'dirs'}`;
    const total = `${entries.length} ${entries.length === 1 ? 'file' : 'files'}`;
    const heading = row(`${title} ${fg('dim', '×')}`, fg('dim', `${dirs} • ${total}`));
    headers.set(body.length, {x: stripTerminalSequences(heading).indexOf('×'), section});
    keys.push(section);
    body.push(heading);

    for (const [folder, group] of folders) {
      const short =
        folder === home || folder.startsWith(home + paths.sep)
          ? `~${folder.slice(home.length)}`
          : folder;

      keys.push(`${section}:${folder}`);
      body.push(row(fg('dim', link(tail(plain(short), end, paths.sep), folder))));

      for (const {path, counts: stats} of group) {
        const fallback = section === 'edits' ? fg('dim', '—') : '';
        const right = stats ? counts(stats.added, stats.removed) : fallback;
        const start = end - visibleWidth(right);

        if (stats && start > 1) {
          starts[body.length] = start;
        }

        const room = start - prefixWidth - (right ? 1 : 0);
        const name = tail(plain(paths.basename(path)), Math.max(2, room));
        keys.push(path);
        body.push(row(`${prefix}${link(name, path)}`, right, start));
      }
    }
  };

  append('edits', files.edits);
  append('reads', files.reads);

  while (body.length < height) {
    body.push(blank);
  }

  const fileAtCounts = (x: number, index: number): string | undefined =>
    x >= (starts[index] ?? end) && x < end ? keys[index] : undefined;

  const clearAt = (x: number, index: number): Section | undefined => {
    const header = headers.get(index);
    return header?.x === x ? header.section : undefined;
  };

  return {files, width, height, body, keys, fileAtCounts, clearAt};
};
