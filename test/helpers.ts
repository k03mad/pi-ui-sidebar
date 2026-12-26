import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import type {TestContext} from 'node:test';

import type {Theme} from '@earendil-works/pi-coding-agent';

export const theme = {
  fg: (_: string, s: string): string => s,
  bold: (s: string): string => s,
} as unknown as Theme;

export const setup = async (t: TestContext): Promise<string> => {
  const root = await mkdtemp(path.join(tmpdir(), 'sidebar-'));
  t.after(() => rm(root, {recursive: true, force: true}));

  t.mock.property(process, 'env', {
    ...process.env,
    PI_CODING_AGENT_DIR: root,
    PI_SESSION_TEMP: path.join(root, 'session'),
    TMPDIR: root,
  });

  return root;
};
