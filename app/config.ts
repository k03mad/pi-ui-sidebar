import {readFile} from 'node:fs/promises';
import path from 'node:path';

import {getAgentDir} from '@earendil-works/pi-coding-agent';

export interface Config {
  diffCommand?: unknown;
  edits?: unknown;
  reads?: unknown;
  marker?: unknown;
}

export const readConfig = async (): Promise<Config | undefined> => {
  try {
    const raw = await readFile(path.join(getAgentDir(), 'ext-config.json'), 'utf8');
    return JSON.parse(raw)['ui-sidebar'] ?? {};
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'ENOENT' ? {} : undefined;
  }
};
