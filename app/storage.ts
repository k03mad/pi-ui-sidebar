import {hash, randomUUID} from 'node:crypto';
import {lstat, mkdir, readFile, rename, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';

import type {Change} from './changes.ts';

const missing = (err: unknown): boolean => (err as NodeJS.ErrnoException).code === 'ENOENT';
const exclusive = {flag: 'wx', mode: 0o600};

interface Index<T> {
  load: () => Promise<T[]>;
  clear: () => Promise<void>;
  save: (rows: T[]) => Promise<void>;
}

interface Storage {
  edits: Index<Change>;
  reads: Index<string>;
  original: (file: string, text?: string) => Promise<string>;
}

// don't follow a pre-existing symlink or use another user's directory in shared temp
const privateDir = async (dir: string, create: boolean): Promise<void> => {
  if (create) {
    try {
      await mkdir(dir, {mode: 0o700});
      return;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') {
        throw err;
      }
    }
  }

  const stat = await lstat(dir);
  // oxlint-disable-next-line no-bitwise -- check group and other permission bits
  const shared = process.getuid && (stat.uid !== process.getuid() || stat.mode & 0o077);

  if (!stat.isDirectory() || shared) {
    throw new Error('Unsafe sidebar directory');
  }
};

export const storage = (session: string): Storage => {
  const temp = process.env['PI_SESSION_TEMP'];
  const managed = temp && path.isAbsolute(temp) ? temp : undefined;
  const root = path.join(managed ?? tmpdir(), 'pi-ui-sidebar');
  const id = /^[a-z0-9_-]+$/i.test(session) ? session : hash('sha256', session);
  const dir = managed ? root : path.join(root, id);
  const originals = path.join(dir, 'originals');

  const check = async (create: boolean): Promise<void> => {
    if (managed && create) {
      await mkdir(managed, {recursive: true, mode: 0o700});
    }

    await privateDir(root, create);

    if (!managed) {
      await privateDir(dir, create);
    }
  };

  const index = <T>(file: string, snapshots?: string): Index<T> => ({
    async load(): Promise<T[]> {
      try {
        await check(false);
        const stat = await lstat(file);

        if (!stat.isFile()) {
          throw new Error('Invalid sidebar index');
        }

        const rows = JSON.parse(await readFile(file, 'utf8'));

        if (!Array.isArray(rows)) {
          throw new TypeError('Invalid sidebar index');
        }

        return rows;
      } catch (err) {
        if (missing(err)) {
          return [];
        }

        throw err;
      }
    },
    async clear(): Promise<void> {
      await check(true);
      await rm(file, {force: true});

      if (snapshots) {
        await rm(snapshots, {recursive: true, force: true});
      }
    },
    async save(rows): Promise<void> {
      await check(true);
      const staging = path.join(dir, `${randomUUID()}.tmp`);

      try {
        await writeFile(staging, JSON.stringify(rows), exclusive);
        await rename(staging, file);
      } catch (err) {
        await rm(staging, {force: true});
        throw err;
      }
    },
  });

  return {
    edits: index(path.join(dir, 'changes.json'), originals),
    reads: index(path.join(dir, 'reads.json')),
    async original(file, text): Promise<string> {
      const folder = path.join(originals, hash('sha256', file));
      const saved = path.join(folder, path.basename(file));
      const create = text !== undefined;
      await check(create);
      await privateDir(originals, create);
      await privateDir(folder, create);

      if (create) {
        await writeFile(saved, text, exclusive);
      } else {
        const stat = await lstat(saved);

        if (!stat.isFile()) {
          throw new Error('Invalid original');
        }
      }

      return saved;
    },
  };
};
