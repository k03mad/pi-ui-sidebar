import type {ExtensionAPI, ExtensionContext, Theme} from '@earendil-works/pi-coding-agent';
import {
  type Component,
  HStack,
  isViewportTUI,
  ScrollView,
  type TUI,
  type TuiMouseEventResult,
  VStack,
} from '@earendil-works/pi-tui';

import {type History, type Section, tracker} from './app/changes.ts';
import {openComparison} from './app/compare.ts';
import {readConfig} from './app/config.ts';
import {panel, type Panel} from './app/panel.ts';

const widget = 'pi-ui-sidebar';

const noop = (): void => {
  // no cached content to invalidate
};

const column = (
  screen: TUI,
  theme: Theme,
  marker: string,
  files: () => History,
  onCompare: (path: string) => void,
  onClear: (section: Section) => void,
): {side: Component; restoreImageRows: (frame: string[]) => void} => {
  let cache: Panel | undefined;

  const invalidate = (): void => {
    cache = undefined;
  };

  const lines = (width: number): Panel => {
    const height = screen.terminal.rows;
    const current = files();

    if (!cache || cache.files !== current || cache.width !== width || cache.height !== height) {
      cache = panel(current, theme, width, height, marker);
    }

    return cache;
  };

  const body: Component = {
    invalidate,
    render: width => lines(width).body,
    // Pi gives the body content coordinates, including the scroll offset
    handleMouse({type, button, x, y}) {
      if (button !== 'left' || (type !== 'press' && type !== 'click')) {
        return;
      }

      const section = cache?.clearAt(x, y);
      const path = cache?.fileAtCounts(x, y);

      if (!section && !path) {
        return;
      }

      if (type === 'click') {
        if (section) {
          onClear(section);
        } else if (path) {
          onCompare(path);
        }
      }

      return {handled: true, render: false};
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

  const side: Component = new HStack([
    {component: gap, basis: 2, shrink: 0},
    {component: scroll, basis: 0, grow: 1},
  ]);

  // Pi forwards leftover wheel motion to the chat even with overscroll: contain
  side.handleMouse = (event): TuiMouseEventResult | undefined => {
    if (event.type !== 'wheel') {
      return;
    }

    scroll.scrollBy(event.wheelDelta ?? 0);
    return {handled: true, render: false};
  };

  // Pi leaves the sidebar cells space-padded on Kitty image rows
  const restoreImageRows = (frame: string[]): void => {
    for (const [row, line] of frame.entries()) {
      if (cache && line.includes('\u001B_G') && line.endsWith(' '.repeat(cache.width))) {
        const text = cache.body[scroll.scrollTop + row];
        frame[row] = text ? line.slice(0, -cache.width) + text : line;
      }
    }
  };

  return {side, restoreImageRows};
};

type Visible = (width: number, height: number) => boolean;

const splitLayout = (original: VStack, side: Component, visible: Visible): HStack => {
  // HStack measures even stretched children. Skip the redundant transcript and list renders
  const chat = new VStack([{component: original, basis: 0, grow: 1}]);
  chat.render = (): string[] => [];
  side.render = (): string[] => [];
  const split = new HStack([{component: chat, basis: 0, grow: 1}]);

  split.addChild(side, {
    basis: 34,
    shrink: 0,
    visible: ({width, height}) => visible(width, height),
  });

  split.render = (width): string[] => original.render(width);
  return split;
};

export default (pi: ExtensionAPI): void => {
  let tui: TUI | undefined;
  let files: History = {edits: [], reads: []};

  const changes = tracker(pi, next => {
    files = next;
    tui?.requestRender();
  });

  const mount = async (ctx: ExtensionContext): Promise<void> => {
    const config = await readConfig();
    changes.configure(config);
    const marker = typeof config?.marker === 'string' ? config.marker : '';

    ctx.ui.setWidget(widget, (screen, theme) => {
      tui = screen;

      // Pi exposes setLayoutRoot but no public getter or pre-overlay hook
      const host = screen as TUI & {
        layoutRoot?: Component;
        compositeOverlays?: (lines: string[], width: number, height: number) => string[];
      };

      const {layoutRoot: original, compositeOverlays} = host;
      let paint: typeof compositeOverlays;
      let split: HStack | undefined;

      if (isViewportTUI(screen) && original instanceof VStack) {
        const {side, restoreImageRows} = column(
          screen,
          theme,
          marker,
          () => files,
          async path => {
            const saved = await changes.original(path);

            if (saved) {
              await openComparison(ctx, saved, path);
            }
          },
          section => changes.clear(ctx, section),
        );

        const visible: Visible = (width, height) =>
          width >= 114 && height >= 16 && files.edits.length + files.reads.length > 0;

        split = splitLayout(original, side, visible);
        screen.setLayoutRoot(split);

        if (compositeOverlays) {
          paint = (lines, width, height): string[] => {
            if (host.layoutRoot === split && visible(width, height)) {
              restoreImageRows(lines);
            }

            return compositeOverlays.call(host, lines, width, height);
          };

          host.compositeOverlays = paint;
        }
      }

      return {
        invalidate: noop,
        render: (): string[] => [],
        dispose(): void {
          if (paint && compositeOverlays && host.compositeOverlays === paint) {
            host.compositeOverlays = compositeOverlays;
          }

          if (split && isViewportTUI(screen) && host.layoutRoot === split) {
            screen.setLayoutRoot(original);
          }

          tui = undefined;
        },
      };
    });
  };

  pi.on('session_start', async (_, ctx) => {
    if (ctx.mode === 'tui') {
      await mount(ctx);
    }
  });

  pi.on('session_shutdown', (_, ctx) => {
    if (tui) {
      ctx.ui.setWidget(widget, undefined);
    }
  });

  pi.registerCommand('sidebar', {
    description: 'Toggle the sidebar or clear edit and read history (on/off/clear)',
    handler: async (args, ctx) => {
      if (ctx.mode !== 'tui') {
        return;
      }

      const mode = args.trim();

      if (mode === 'clear') {
        await changes.clear(ctx);
        return;
      }

      const enabled = mode ? mode !== 'off' : !tui;

      if (enabled && !tui) {
        await mount(ctx);
      }

      if (!enabled && tui) {
        ctx.ui.setWidget(widget, undefined);
      }
    },
  });
};
