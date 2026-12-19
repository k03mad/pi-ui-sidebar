import {readFile} from 'node:fs/promises';
import path from 'node:path';

import {getAgentDir} from '@earendil-works/pi-coding-agent';
import {visibleWidth} from '@earendil-works/pi-tui';

interface Config {
  diffCommand?: unknown;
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

export type Marker = readonly [regular: string, last: string];

const branches: Marker = ['├', '└'];

const markers = new Map<string, Marker>([
  ['dot', ['·', '·']],
  ['bullet', ['•', '•']],
  ['chevron', ['›', '›']],
  ['branches', branches],
  ['tree', ['├─', '╰─']],
  ['vertical', ['│', '╰']],
]);

export const fileMarker = (value: unknown): Marker => {
  if (typeof value !== 'string') {
    return branches;
  }

  const preset = markers.get(value);

  if (preset) {
    return preset;
  }

  if (
    /[\s\p{Cc}\p{Bidi_Control}]/u.test(value) ||
    new Intl.Segmenter().segment(value).containing(0)?.segment !== value ||
    !visibleWidth(value)
  ) {
    return branches;
  }

  return [value, value];
};
