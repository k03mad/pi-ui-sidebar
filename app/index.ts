import type {ExtensionAPI, SessionManager, Theme} from '@earendil-works/pi-coding-agent';
import {type Component, type TUI, TuiAltScreen, VStack} from '@earendil-works/pi-tui';

import {type History, type Section, tracker} from './lib/changes.ts';
import {openComparison} from './lib/compare.ts';
import {readConfig} from './lib/config.ts';
import {column, type Column, splitLayout} from './ui/column.ts';
import {restoreImages} from './ui/images.ts';
import {panel, type Panel} from './ui/panel.ts';
import {sessions} from './ui/sessions.ts';
import {columnWidth, panelWidth, slide, type Slide} from './ui/slide.ts';

const widget = 'pi-ui-sidebar';

const fileColumn = (
  screen: TUI,
  theme: Theme,
  marker: string,
  motion: Slide,
  files: () => History,
  onCompare: (path: string) => void,
  onClear: (section: Section) => void,
): Column => {
  let cache: Panel | undefined;

  const body: Component = {
    invalidate() {
      cache = undefined;
    },
    render(width) {
      const height = screen.terminal.rows;
      const current = files();

      if (!cache || cache.files !== current || cache.width !== width || cache.height !== height) {
        cache = panel(current, theme, width, height, marker);
      }

      return cache.body;
    },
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

  return column(
    screen,
    theme,
    'right',
    () => motion,
    body,
    () => cache?.keys,
  );
};

export default (pi: ExtensionAPI): void => {
  let tui: TUI | undefined;
  let files: History = {edits: [], reads: []};

  const changes = tracker(pi, next => {
    files = next;
    tui?.requestRender();
  });

  pi.on('session_start', async (_, ctx) => {
    if (ctx.mode !== 'tui') {
      return;
    }

    const config = await readConfig();
    changes.configure(config);

    if (!config) {
      ctx.ui.notify(
        'ui-sidebar: Cannot read settings. Tracking disabled. Fix ext-config.json and run /reload.',
        'warning',
      );

      return;
    }

    const marker = typeof config.marker === 'string' ? config.marker : '';

    ctx.ui.setWidget(widget, (screen, theme) => {
      tui = screen;
      let detach: (() => void) | undefined;

      // Pi exposes setLayoutRoot but no public getter
      if (screen instanceof TuiAltScreen && screen['layoutRoot'] instanceof VStack) {
        const original = screen['layoutRoot'];

        const browser = sessions(
          ctx.sessionManager as SessionManager,
          theme,
          () => screen.requestRender(),
          pi,
        );

        const navigation = column(
          screen,
          theme,
          'left',
          scroll =>
            slide(
              screen,
              'left',
              () => true,
              browser.open,
              key => browser.navigate(key, scroll),
            ),
          browser,
        );

        // on smaller terminals temporarily give the file column's space to sessions
        const right = slide(
          screen,
          'right',
          width =>
            (!navigation.motion.active || width >= 2 * columnWidth) &&
            files.edits.length + files.reads.length > 0,
        );

        const history = fileColumn(
          screen,
          theme,
          marker,
          right,
          () => files,
          async path => {
            const saved = await changes.original(path);

            if (saved) {
              await openComparison(ctx, saved, path);
            }
          },
          section => changes.clear(ctx, section),
        );

        const split = splitLayout(original, navigation, history);
        screen.setLayoutRoot(split);
        const detachImages = restoreImages(screen, split, panelWidth, history.rowAt);

        detach = (): void => {
          browser.dispose();
          navigation.motion.dispose();
          right.dispose();
          detachImages();

          if (screen['layoutRoot'] === split) {
            screen.setLayoutRoot(original);
          }
        };
      }

      return {
        invalidate(): void {
          // no cached content to invalidate
        },
        render: (): string[] => [],
        dispose(): void {
          detach?.();
          tui = undefined;
        },
      };
    });
  });

  pi.on('session_shutdown', (_, ctx) => {
    if (tui) {
      ctx.ui.setWidget(widget, undefined);
    }
  });
};
