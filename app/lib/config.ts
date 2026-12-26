import {readFile} from 'node:fs/promises';
import path from 'node:path';

import {getAgentDir} from '@earendil-works/pi-coding-agent';

export interface Config {
  diffCommand?: unknown;
  edits?: boolean;
  reads?: boolean;
  marker?: unknown;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export const readConfig = async (): Promise<Config | undefined> => {
  try {
    const raw = await readFile(path.join(getAgentDir(), 'ext-config.json'), 'utf8');
    const settings: unknown = JSON.parse(raw);

    if (!isObject(settings)) {
      return undefined;
    }

    const {'ui-sidebar': config = {}} = settings;

    if (
      !isObject(config) ||
      ('edits' in config && typeof config['edits'] !== 'boolean') ||
      ('reads' in config && typeof config['reads'] !== 'boolean')
    ) {
      return undefined;
    }

    return config;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'ENOENT' ? {} : undefined;
  }
};
