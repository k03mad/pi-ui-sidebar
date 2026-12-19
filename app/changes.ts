import {lstat, readFile} from 'node:fs/promises';
import {homedir, tmpdir} from 'node:os';
import paths from 'node:path';
import {fileURLToPath} from 'node:url';

import type {ExtensionAPI, ExtensionContext} from '@earendil-works/pi-coding-agent';
import {diffLines} from 'diff';

import {storage} from './storage.ts';

const maxBytes = 1024 * 1024;
const maxLines = 12_000;
const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});
interface Counts {
  added: number;
  removed: number;
}

export interface Change {
  path: string;
  kind: 'A' | 'M';
  counts?: Counts | undefined;
}

interface Tracker {
  clear: (ctx: ExtensionContext) => Promise<void>;
  original: (path: string) => Promise<string | undefined>;
}

const pathKey = (path: string): string => {
  if (process.platform === 'win32') {
    return path.toLowerCase();
  }

  if (process.platform === 'darwin') {
    return path.replace(/^\/private(?=\/(?:tmp|var)(?:\/|$))/, '');
  }

  return path;
};

const tempRoots = (): Set<string> => {
  const {PI_SESSION_TEMP, TMPDIR, TMP, TEMP} = process.env;
  const dirs = [PI_SESSION_TEMP, TMPDIR, TMP, TEMP, tmpdir()];

  if (process.platform !== 'win32') {
    dirs.push('/tmp', '/var/tmp');
  }

  const roots = new Set<string>();

  for (const dir of dirs) {
    if (!dir || !paths.isAbsolute(dir)) {
      continue;
    }

    const root = pathKey(paths.resolve(dir));

    if (root !== paths.parse(root).root) {
      roots.add(root);
    }
  }

  return roots;
};

const target = (value: unknown, cwd: string, roots = tempRoots()): string | undefined => {
  if (typeof value !== 'string' || !value) {
    return;
  }

  try {
    const name = value
      .replace(/^@/, '')
      .replaceAll(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/gu, ' ');

    const path = paths.resolve(
      cwd,
      name.startsWith('file://') ? fileURLToPath(name) : name.replace(/^~(?=\/|$)/, homedir()),
    );

    const key = pathKey(path);

    for (const root of roots) {
      if (key === root || key.startsWith(root + paths.sep)) {
        return;
      }
    }

    return path;
  } catch {
    return undefined;
  }
};

const lineCount = (text: string): number => {
  let lines = text && !text.endsWith('\n') ? 1 : 0;

  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) {
    if (++lines > maxLines) {
      break;
    }
  }

  return lines;
};

// null means the path did not exist; undefined means no safe comparison is available
const snapshot = async (path: string): Promise<string | null | undefined> => {
  try {
    const stat = await lstat(path);

    if (!stat.isFile() || stat.size > maxBytes) {
      return;
    }

    const bytes = await readFile(path);

    if (bytes.length > maxBytes || bytes.includes(0)) {
      return;
    }

    const text = decoder.decode(bytes);
    return lineCount(text) <= maxLines ? text : undefined;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'ENOENT' ? null : undefined;
  }
};

const compare = (base: string, next: string): Counts | undefined => {
  if (base === next) {
    return {added: 0, removed: 0};
  }

  if (!base || !next) {
    return {added: lineCount(next), removed: lineCount(base)};
  }

  const chunks = diffLines(base, next, {timeout: 20});

  if (!chunks) {
    return;
  }

  let added = 0;
  let removed = 0;

  for (const chunk of chunks) {
    if (chunk.added) {
      added += chunk.count;
    }

    if (chunk.removed) {
      removed += chunk.count;
    }
  }

  return {added, removed};
};

export const tracker = (pi: ExtensionAPI, update: (files: Change[]) => void): Tracker => {
  const files = new Map<string, Change>();
  const pending = new Map<string, {path: string; before: string | null | undefined}>();
  let store: ReturnType<typeof storage> | undefined;
  let dirty = false;
  let warned = false;

  const warn = (ctx: ExtensionContext): void => {
    if (!warned) {
      ctx.ui.notify(
        'ui-sidebar: Cannot access sidebar storage. Check temp directory permissions.',
        'warning',
      );
    }

    warned = true;
  };

  // retain reverted files in the index so another edit still uses the first original
  const refresh = (): void => {
    const visible = [...files.values()].filter(
      ({kind, counts}) => kind === 'A' || !counts || counts.added || counts.removed,
    );

    visible.sort(
      ({path: a}, {path: b}) =>
        paths.dirname(a).localeCompare(paths.dirname(b)) ||
        paths.extname(a).localeCompare(paths.extname(b)) ||
        paths.basename(a).localeCompare(paths.basename(b)),
    );

    update(visible);
  };

  const reset = (): void => {
    files.clear();
    pending.clear();
    dirty = false;
    warned = false;
  };

  // runs after all session_start handlers, including the one setting PI_SESSION_TEMP
  pi.on('resources_discover', async (_, ctx) => {
    if (ctx.mode !== 'tui') {
      return;
    }

    store = storage(ctx.sessionManager.getSessionId());
    reset();
    const roots = tempRoots();

    try {
      for (const row of await store.load()) {
        if (!row?.path || target(row.path, ctx.cwd, roots) !== row.path) {
          continue;
        }

        if (row.kind !== 'A' && row.kind !== 'M') {
          continue;
        }

        if (
          row.counts &&
          (!Number.isSafeInteger(row.counts.added) || !Number.isSafeInteger(row.counts.removed))
        ) {
          continue;
        }

        files.set(row.path, row);
      }
    } catch {
      warn(ctx);
    }

    refresh();
  });

  pi.on('tool_call', async (event, ctx) => {
    if (!store || (event.toolName !== 'edit' && event.toolName !== 'write')) {
      return;
    }

    const path = target(event.input.path, ctx.cwd);

    if (!path) {
      return;
    }

    const before = files.has(path) ? undefined : await snapshot(path);
    pending.set(event.toolCallId, {path, before});
  });

  pi.on('tool_result', async (event, ctx) => {
    const call = pending.get(event.toolCallId);
    pending.delete(event.toolCallId);

    if (!store || !call || event.isError) {
      return;
    }

    const {path, before} = call;
    const known = files.get(path);
    const kind = known?.kind ?? (before === null && event.toolName === 'write' ? 'A' : 'M');
    let base = kind === 'A' ? '' : before;
    const after = await snapshot(path);

    try {
      if (!known && typeof base === 'string' && typeof after === 'string') {
        await store.original(path, base);
      } else if (known && kind === 'M') {
        base = await snapshot(await store.original(path));
      }
    } catch {
      warn(ctx);
    }

    const counts =
      typeof base === 'string' && typeof after === 'string' ? compare(base, after) : undefined;

    if (
      known &&
      known.counts?.added === counts?.added &&
      known.counts?.removed === counts?.removed
    ) {
      return;
    }

    files.set(path, {path, kind, counts});
    dirty = true;
    refresh();
  });

  pi.on('tool_execution_end', event => {
    pending.delete(event.toolCallId);
  });

  const flush = async (_: unknown, ctx: ExtensionContext): Promise<void> => {
    if (!dirty || !store) {
      return;
    }

    try {
      await store.save([...files.values()]);
      dirty = false;
    } catch {
      warn(ctx);
    }
  };

  pi.on('turn_end', flush);
  pi.on('session_shutdown', flush);

  return {
    async clear(ctx): Promise<void> {
      try {
        await store?.clear();
        reset();
        refresh();
      } catch {
        warn(ctx);
      }
    },
    async original(path): Promise<string | undefined> {
      let saved: string | undefined;

      try {
        saved = await store?.original(path);
      } catch {
        // the original may have been cleaned up since the last edit
      }

      return saved;
    },
  };
};
