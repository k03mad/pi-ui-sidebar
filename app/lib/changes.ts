import {lstat, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {homedir, tmpdir} from 'node:os';
import paths from 'node:path';
import {fileURLToPath} from 'node:url';

import {
  type ExtensionAPI,
  type ExtensionContext,
  getPackageDir,
} from '@earendil-works/pi-coding-agent';
import {diffLines} from 'diff';

import type {Config} from './config.ts';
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

export interface History {
  edits: Change[];
  reads: {path: string}[];
}

export type Section = keyof History;

interface Tracker {
  configure: (config: Config | undefined) => void;
  clear: (ctx: ExtensionContext, section?: Section) => Promise<void>;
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

interface Candidate {
  absolutePath: string;
}

interface ToolPaths {
  resolveToCwd: (file: string, cwd: string) => string;
  readCandidates: (file: string, cwd: string) => Candidate[];
  findExisting: (candidates: Candidate[], probe: typeof lstat) => Promise<{candidate: Candidate}>;
}

const {resolveToCwd, readCandidates, findExisting} = ((): Partial<ToolPaths> => {
  try {
    const load = createRequire(paths.join(getPackageDir(), 'package.json'));
    return load('./dist/core/tools/path-utils.js') as Partial<ToolPaths>;
  } catch {
    // bundled hosts may not expose internal modules
    return {};
  }
})();

const tracked = (path: unknown, roots: Set<string>): path is string => {
  if (typeof path !== 'string' || !paths.isAbsolute(path) || paths.resolve(path) !== path) {
    return false;
  }

  const key = pathKey(path);

  for (const root of roots) {
    if (key === root || key.startsWith(root + paths.sep)) {
      return false;
    }
  }

  return true;
};

const target = async (value: unknown, cwd: string, tool: string): Promise<string | undefined> => {
  if (typeof value !== 'string' || !value) {
    return;
  }

  try {
    let path: string;

    if (tool !== 'write' && readCandidates && findExisting) {
      // use Pi's spelling order and async probes, including on network mounts
      const result = await findExisting(readCandidates(value, cwd), lstat);
      path = result.candidate.absolutePath;
    } else if (resolveToCwd) {
      path = resolveToCwd(value, cwd);
    } else {
      const file = value.startsWith('file://')
        ? fileURLToPath(value)
        : value.replace(/^~(?=\/|$)/, homedir());

      path = paths.resolve(cwd, file);
    }

    return tracked(path, tempRoots()) ? path : undefined;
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

const byPath = ({path: a}: {path: string}, {path: b}: {path: string}): number =>
  paths.dirname(a).localeCompare(paths.dirname(b)) ||
  paths.extname(a).localeCompare(paths.extname(b)) ||
  paths.basename(a).localeCompare(paths.basename(b));

export const tracker = (pi: ExtensionAPI, update: (files: History) => void): Tracker => {
  const files = new Map<string, Change>();
  const reads = new Set<string>();
  const dirty = new Set<Section>();
  const pending = new Map<string, {path: string; before: string | null | undefined}>();
  let trackEdits = true;
  let trackReads = true;
  let store: ReturnType<typeof storage> | undefined;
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
    const edits = trackEdits
      ? [...files.values()].filter(
          ({kind, counts}) => kind === 'A' || !counts || counts.added || counts.removed,
        )
      : [];

    const edited = new Set(edits.map(file => file.path));

    const visibleReads = trackReads
      ? [...reads].filter(path => !edited.has(path)).map(path => ({path}))
      : [];

    edits.sort(byPath);
    visibleReads.sort(byPath);
    update({edits, reads: visibleReads});
  };

  // runs after all session_start handlers, including the one setting PI_SESSION_TEMP
  pi.on('resources_discover', async (_, ctx) => {
    if (ctx.mode !== 'tui') {
      return;
    }

    store = storage(ctx.sessionManager.getSessionId());
    files.clear();
    reads.clear();
    pending.clear();
    dirty.clear();
    warned = false;
    const roots = tempRoots();

    try {
      for (const row of await store.edits.load()) {
        if (!tracked(row?.path, roots)) {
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

    try {
      for (const path of await store.reads.load()) {
        if (tracked(path, roots)) {
          reads.add(path);
        }
      }
    } catch {
      warn(ctx);
    }

    refresh();
  });

  pi.on('tool_call', async (event, ctx) => {
    if (!store || !trackEdits || (event.toolName !== 'edit' && event.toolName !== 'write')) {
      return;
    }

    const path = await target(event.input.path, ctx.cwd, event.toolName);

    if (!path) {
      return;
    }

    const before = files.has(path) ? undefined : await snapshot(path);
    pending.set(event.toolCallId, {path, before});
  });

  pi.on('tool_result', async (event, ctx) => {
    if (!store || event.isError) {
      return;
    }

    if (trackReads && event.toolName === 'read') {
      const path = await target(event.input['path'], ctx.cwd, event.toolName);

      if (path && !reads.has(path)) {
        reads.add(path);
        dirty.add('reads');
        refresh();
      }

      return;
    }

    const call = pending.get(event.toolCallId);
    pending.delete(event.toolCallId);

    if (!call) {
      return;
    }

    const {path, before} = call;
    const known = files.get(path);
    let kind = known?.kind ?? (before === null && event.toolName === 'write' ? 'A' : 'M');
    let base = kind === 'A' ? '' : before;
    const after = await snapshot(path);
    let reuseOriginal = known?.kind === 'M';

    if (!known && typeof base === 'string' && typeof after === 'string') {
      try {
        await store.original(path, base);
      } catch (err) {
        // the session may have stopped before turn_end saved the index
        if ((err as NodeJS.ErrnoException).code === 'EEXIST') {
          reuseOriginal = true;
        } else {
          warn(ctx);
        }
      }
    }

    if (reuseOriginal) {
      try {
        base = await snapshot(await store.original(path));

        if (base) {
          kind = 'M';
        }
      } catch {
        base = undefined;
        warn(ctx);
      }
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
    dirty.add('edits');
    refresh();
  });

  pi.on('tool_execution_end', event => {
    pending.delete(event.toolCallId);
  });

  const flush = async (_: unknown, ctx: ExtensionContext): Promise<void> => {
    if (!store) {
      return;
    }

    for (const section of dirty) {
      try {
        await (section === 'edits'
          ? store.edits.save([...files.values()])
          : store.reads.save([...reads]));

        dirty.delete(section);
      } catch {
        warn(ctx);
      }
    }
  };

  pi.on('turn_end', flush);
  pi.on('session_shutdown', flush);

  return {
    configure(config): void {
      trackEdits = config !== undefined && config.edits !== false;
      trackReads = config !== undefined && config.reads !== false;

      if (!trackEdits) {
        pending.clear();
      }

      refresh();
    },
    async clear(ctx, section): Promise<void> {
      for (const key of ['edits', 'reads'] as const) {
        if (section && section !== key) {
          continue;
        }

        try {
          await store?.[key].clear();
          dirty.delete(key);

          if (key === 'edits') {
            files.clear();
            pending.clear();
          } else {
            reads.clear();
          }
        } catch {
          warn(ctx);
        }
      }

      refresh();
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
