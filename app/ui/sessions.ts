import path from 'node:path';

import type {ExtensionAPI, SessionManager, Theme} from '@earendil-works/pi-coding-agent';
import {
  type Component,
  type ScrollView,
  truncateToWidth,
  type TuiMouseEventResult,
  visibleWidth,
} from '@earendil-works/pi-tui';

import {discover, resumer, type Session} from '../lib/sessions.ts';

import {plain} from './panel.ts';
import {panelWidth} from './slide.ts';

type FolderView = 'collapsed' | 'recent' | 'all';

interface Browser extends Component {
  open: () => Promise<void>;
  navigate: (key: 'up' | 'down' | 'enter', scroll: ScrollView) => void;
  dispose: () => void;
}

const age = (time: number): string => {
  const minutes = Math.floor((Date.now() - time) / 60_000);

  if (minutes < 1) {
    return 'now';
  }

  if (minutes < 60) {
    return `${minutes}m`;
  }

  return minutes < 1440 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 1440)}d`;
};

export const sessions = (
  manager: SessionManager,
  theme: Theme,
  redraw: () => void,
  pi: ExtensionAPI,
): Browser => {
  const select = resumer(pi);
  const views = new Map<string, FolderView>();
  const current = manager.getSessionFile();
  const currentFolder = manager.getCwd();
  const controller = new AbortController();
  const {signal} = controller;
  let folders = new Map<string, Session[]>();
  let status = 'Loading…';
  let loaded = 0;
  let loading = false;
  let cache: {width: number; lines: string[]} | undefined;
  const items: {id: string; action: (() => void) | undefined}[] = [];
  let selected: string | undefined;

  const invalidate = (): void => {
    cache = undefined;
  };

  const update = (next: Map<string, Session[]>): void => {
    folders = next;
    invalidate();
    redraw();
  };

  const open = async (): Promise<void> => {
    selected = undefined;
    invalidate();

    if (loading || (loaded && Date.now() - loaded < 30_000)) {
      return;
    }

    loading = true;
    status = 'Loading…';

    try {
      await discover(manager, signal, update);
      loaded = Date.now();
      status = 'No saved sessions';
    } catch {
      status = 'Cannot load sessions';
    } finally {
      loading = false;

      if (!signal.aborted) {
        invalidate();
        redraw();
      }
    }
  };

  const setView = (cwd: string, view: FolderView): void => {
    views.set(cwd, view);
    invalidate();
    redraw();
  };

  const showAll = (cwd: string, entries: Session[]): void => {
    if (selected) {
      selected = entries.find((entry, index) => index >= 3 && entry.path !== current)?.path;
    }

    setView(cwd, 'all');
  };

  const render = (width: number): string[] => {
    if (cache?.width === width) {
      return cache.lines;
    }

    items.length = 0;
    const fg = theme.fg.bind(theme);
    const lines = [theme.bold(fg('warning', ' Sessions'))];
    const names = Map.groupBy(folders.keys(), cwd => path.basename(cwd));
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;

    const append = (id: string, text: string, action?: () => void): void => {
      items.push({id, action});

      lines.push(
        id === selected ? theme.bg('selectedBg', truncateToWidth(text, width - 1, '', true)) : text,
      );
    };

    const dated = (text: string, modified: number): string => {
      const when = age(modified);
      const left = truncateToWidth(text, width - visibleWidth(when) - 2, '…', true);
      return left + fg('dim', ` ${when}`);
    };

    if (folders.size === 0) {
      lines.push(fg('dim', ` ${status}`));
    }

    for (const [cwd, entries] of folders) {
      const latest = entries[0]?.modified ?? 0;
      const recent = cwd === currentFolder || latest > cutoff;
      const view = views.get(cwd) ?? (recent ? 'recent' : 'collapsed');
      const closed = view === 'collapsed';
      const name = path.basename(cwd);
      const label = name && names.get(name)?.length === 1 ? name : cwd;
      const heading = theme.bold(fg('muted', (closed ? ' ▸ ' : ' ▾ ') + plain(label)));

      append(cwd, closed ? dated(heading, latest) : truncateToWidth(heading, width - 1, '…'), () =>
        setView(cwd, closed ? 'recent' : 'collapsed'),
      );

      if (closed) {
        continue;
      }

      const visible =
        view === 'all'
          ? entries
          : entries.filter((entry, index) => index < 3 || entry.path === current);

      for (const entry of visible) {
        const active = entry.path === current;
        const title = active ? manager.getSessionName() || entry.title : entry.title;
        const text = `${active ? ' ● ' : '   '}${plain(title).replaceAll(/\s+/gu, ' ').trim()}`;

        append(
          entry.path,
          dated(active ? fg('accent', text) : text, entry.modified),
          active ? undefined : (): void => select(entry.path),
        );
      }

      const hidden = entries.length - visible.length;

      if (hidden > 0) {
        append(`more:${cwd}`, fg('dim', `   Show ${hidden} more`), () => showAll(cwd, entries));
      }
    }

    cache = {width, lines};
    return lines;
  };

  return {
    open,
    render,
    invalidate,
    dispose: () => controller.abort(),
    navigate(key, scroll): void {
      // use stable paths, not row numbers: partial results can reorder the list
      render(panelWidth);
      const index = items.findIndex(item => item.id === (selected ?? current));
      const top = scroll.scrollTop;
      const bottom = top + scroll.viewportHeight - 1;
      // the heading occupies row zero
      const row = index + 1;
      const visible = index !== -1 && row >= top && row <= bottom;

      if (key === 'enter') {
        if (selected && visible) {
          items[index]?.action?.();
        }

        return;
      }

      const next = visible ? row + (key === 'down' ? 1 : -1) : top;
      const target = Math.max(1, Math.min(items.length, next));
      selected = items[target - 1]?.id;

      if (target < top || target > bottom) {
        scroll.scrollTo(target < top ? target : target - scroll.viewportHeight + 1);
      }

      invalidate();
      redraw();
    },
    handleMouse({type, button, y}): TuiMouseEventResult | undefined {
      const action = items[y - 1]?.action;

      if (!action || button !== 'left' || (type !== 'press' && type !== 'click')) {
        return;
      }

      if (type === 'click') {
        selected = undefined;
        action();
      }

      return {handled: true, render: false};
    },
  };
};
