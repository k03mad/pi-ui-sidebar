import type {ExtensionAPI, ExtensionContext, Theme} from '@earendil-works/pi-coding-agent';
import {
  type Component,
  HStack,
  isViewportTUI,
  ScrollView,
  type TUI,
  type TuiMouseEventResult,
  truncateToWidth,
  VStack,
} from '@earendil-works/pi-tui';

import {type Change, tracker} from './app/changes.ts';
import {openDiff} from './app/diff.ts';
import {panel, type Panel} from './app/panel.ts';

const widget = 'pi-ui-sidebar';
const fits = (width: number, height: number): boolean => width >= 114 && height >= 16;

const noop = (): void => {
  // no cached content to invalidate
};

const column = (
  screen: TUI,
  theme: Theme,
  files: () => Change[],
  onDiff: (path: string) => void,
  onClear: () => void,
): Component => {
  let cache: Panel | undefined;

  const invalidate = (): void => {
    cache = undefined;
  };

  const lines = (width: number): Panel => {
    const height = screen.terminal.rows;
    const current = files();

    if (!cache || cache.files !== current || cache.width !== width || cache.height !== height) {
      cache = panel(current, theme, width, height);
    }

    return cache;
  };

  const header: Component = {
    invalidate,
    render: width => lines(width).header,
    handleMouse({type, button, x}) {
      if (x !== cache?.clearX || button !== 'left') {
        return;
      }

      if (type === 'click') {
        onClear();
      }

      return {handled: true, render: false};
    },
  };

  let pressed: {path: string; x: number; y: number} | undefined;

  const body: Component = {
    invalidate,
    render: width => lines(width).body,
    // Pi gives the body content coordinates, including the scroll offset
    handleMouse({type, button, x, y}) {
      if (type === 'move') {
        return;
      }

      const from = pressed;
      pressed = undefined;

      if (type !== 'press' && type !== 'release') {
        return;
      }

      const path = cache?.diffAt(x, y);

      if (!path) {
        return;
      }

      if (type === 'press' && button === 'left') {
        pressed = {path, x, y};
      }

      if (type === 'release' && from?.path === path && from.x === x && from.y === y) {
        onDiff(path);
      }
    },
  };

  const scroll = new (class extends ScrollView {
    private keys: string[] = [];

    public override updateLayout(content: number, viewport: number, redraw: () => void): void {
      // keep the first visible path in place when new files appear above it
      const top = this.scrollTop;
      super.updateLayout(content, viewport, redraw);

      if (!cache || cache.keys === this.keys) {
        return;
      }

      const anchor = top > 0 && this.keys[top];
      this.keys = cache.keys;
      const index = anchor ? this.keys.indexOf(anchor) : -1;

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

  const list = new VStack([header, {component: scroll, basis: 0, grow: 1}]);

  const side: Component = new HStack([
    {component: gap, basis: 2, shrink: 0},
    {component: list, basis: 0, grow: 1},
  ]);

  // Pi forwards leftover wheel motion to the chat even with overscroll: contain
  side.handleMouse = (event): TuiMouseEventResult | undefined => {
    if (event.type !== 'wheel') {
      return;
    }

    scroll.scrollBy(event.wheelDelta ?? 0);
    return {handled: true, render: false};
  };

  return side;
};

const splitLayout = (original: VStack, side: Component, hasFiles: () => boolean): HStack => {
  // HStack measures even stretched children. Skip the redundant transcript and list renders
  const chat = new VStack([{component: original, basis: 0, grow: 1}]);
  chat.render = (): string[] => [];
  side.render = (): string[] => [];
  const split = new HStack([{component: chat, basis: 0, grow: 1}]);

  split.addChild(side, {
    basis: 34,
    shrink: 0,
    visible: ({width, height}) => hasFiles() && fits(width, height),
  });

  split.render = (width): string[] => original.render(width);
  return split;
};

export default (pi: ExtensionAPI): void => {
  let tui: TUI | undefined;
  let files: Change[] = [];

  const changes = tracker(pi, next => {
    files = next;
    tui?.requestRender();
  });

  const mount = (ctx: ExtensionContext): void => {
    ctx.ui.setWidget(widget, (screen, theme) => {
      tui = screen;
      // Pi exposes setLayoutRoot but no public getter; only wrap a known fullscreen root
      const host = screen as TUI & {layoutRoot?: Component};
      const original = host.layoutRoot;
      let split: HStack | undefined;

      if (isViewportTUI(screen) && original instanceof VStack) {
        const side = column(
          screen,
          theme,
          () => files,
          async path => {
            const saved = await changes.original(path);

            if (saved) {
              await openDiff(ctx, saved, path);
            }
          },
          async () => {
            const confirmed = await ctx.ui.confirm(
              'Clear sidebar?',
              'Discard saved diffs and start tracking from now. Your files will not change.',
            );

            if (confirmed) {
              await changes.clear(ctx);
            }
          },
        );

        split = splitLayout(original, side, () => files.length > 0);
        screen.setLayoutRoot(split);
      }

      return {
        invalidate: noop,
        render(width): string[] {
          if (files.length === 0) {
            return [];
          }

          if (
            split &&
            host.layoutRoot === split &&
            fits(screen.terminal.columns, screen.terminal.rows)
          ) {
            return [];
          }

          return [truncateToWidth(theme.fg('dim', ` Edits ${files.length}`), width)];
        },
        dispose(): void {
          if (split && isViewportTUI(screen) && host.layoutRoot === split) {
            screen.setLayoutRoot(original);
          }

          tui = undefined;
        },
      };
    });
  };

  pi.on('session_start', (_, ctx) => {
    if (ctx.mode === 'tui') {
      mount(ctx);
    }
  });

  pi.on('session_shutdown', (_, ctx) => {
    if (tui) {
      ctx.ui.setWidget(widget, undefined);
    }
  });

  pi.registerCommand('sidebar', {
    description: 'Toggle the session sidebar (on/off)',
    handler: (args, ctx) => {
      if (ctx.mode === 'tui') {
        const mode = args.trim();
        const enabled = mode ? mode !== 'off' : !tui;

        if (enabled && !tui) {
          mount(ctx);
        }

        if (!enabled && tui) {
          ctx.ui.setWidget(widget, undefined);
        }
      }

      return Promise.resolve();
    },
  });
};
