import {CustomEditor} from '@earendil-works/pi-coding-agent';
import {isKeyRelease, isKeyRepeat, matchesKey, type TuiAltScreen} from '@earendil-works/pi-tui';

export const panelWidth = 32;
export const columnWidth = panelWidth + 2;
const duration = 180;

export interface Slide {
  readonly offset: number;
  readonly active: boolean;
  visible: (width: number) => boolean;
  dispose: () => void;
}

export const slide = (
  screen: TuiAltScreen,
  key: 'left' | 'right',
  enabled: (width: number) => boolean,
  onOpen?: () => void,
  navigate?: (key: 'up' | 'down' | 'enter') => void,
): Slide => {
  let open = key === 'right';
  let offset = panelWidth;
  let timer: NodeJS.Timeout | undefined;

  const available = (width: number): boolean => width >= columnWidth && enabled(width);

  const stop = (): void => {
    clearInterval(timer);
    timer = undefined;
  };

  const animate = (): void => {
    const from = offset;
    const to = open ? 0 : panelWidth;
    const start = Date.now();
    stop();

    if (from === to) {
      return;
    }

    timer = setInterval(() => {
      const elapsed = Math.max(0, Date.now() - start);
      const remaining = Math.max(0, 1 - elapsed / duration);
      offset = Math.round(to + (from - to) * remaining ** 2);

      if (offset === to) {
        stop();
      }

      screen.requestRender();
    }, 16);
  };

  const detach = screen.addInputListener(data => {
    const direction =
      open && navigate && (['up', 'down', 'enter'] as const).find(k => matchesKey(data, k));

    if ((!direction && !matchesKey(data, key)) || isKeyRelease(data)) {
      return;
    }

    const editor = screen.getFocusedComponent();

    if (
      !(editor instanceof CustomEditor) ||
      editor.getText() ||
      editor.capturesViewportInput ||
      screen.hasOverlay() ||
      !available(screen.terminal.columns)
    ) {
      return;
    }

    if (direction) {
      if (direction !== 'enter' || !isKeyRepeat(data)) {
        navigate(direction);
      }

      return {consume: true};
    }

    if (isKeyRepeat(data)) {
      return;
    }

    open = !open;

    if (open) {
      onOpen?.();
    }

    animate();
    screen.requestRender();
    return {consume: true};
  });

  return {
    get active(): boolean {
      return open || offset < panelWidth;
    },
    get offset(): number {
      return offset;
    },
    visible(width): boolean {
      if (!available(width)) {
        stop();
        offset = panelWidth;
        return false;
      }

      if (open && !timer && offset) {
        animate();
      }

      return open || offset < panelWidth;
    },
    dispose(): void {
      stop();
      detach();
    },
  };
};
