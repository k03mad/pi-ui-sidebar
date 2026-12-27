import {mkdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';

import type {Change} from '../app/lib/changes.ts';

const files: Change[] = [
  {path: '/work/shop/src/cart/totals.ts', kind: 'M', counts: {added: 14, removed: 6}},
  {path: '/work/shop/src/cart/coupon.ts', kind: 'A', counts: {added: 38, removed: 0}},
  {path: '/work/shop/src/ui/Cart.tsx', kind: 'M', counts: {added: 9, removed: 4}},
  {path: '/work/shop/src/ui/CouponField.tsx', kind: 'A', counts: {added: 26, removed: 0}},
  {path: '/work/shop/tests/cart.test.ts', kind: 'M', counts: {added: 12, removed: 3}},
  {path: '/work/shop/tests/coupon.test.ts', kind: 'A', counts: {added: 45, removed: 0}},
];

const reads = [
  '/work/shop/package.json',
  '/work/shop/src/cart/totals.ts',
  '/work/shop/src/cart/items.ts',
  '/work/shop/src/cart/prices.ts',
];

const setup = async ({
  home,
  cwd,
  agent,
}: {
  home: string;
  cwd: string;
  agent: string;
}): Promise<string[]> => {
  const saved = path.join(agent, 'sessions', 'demo');
  const session = path.join(saved, 'cart.jsonl');
  const directory = path.join(home, 'pi-ui-sidebar', '00000000-0000-4000-8000-000000000001');
  const template = await readFile(path.join(import.meta.dirname, 'session.jsonl'), 'utf8');
  const now = Date.now();
  await mkdir(saved, {recursive: true});

  const cart = template
    .trim()
    .split('\n')
    .map(line => {
      const entry = JSON.parse(line);

      if (entry.type === 'session') {
        entry.cwd = cwd;
      } else {
        entry.message.timestamp = now;
      }

      return JSON.stringify(entry);
    });

  cart.push(
    JSON.stringify({
      type: 'session_info',
      name: 'Cart coupons',
      id: '00000005',
      parentId: '00000004',
      timestamp: new Date(now),
    }),
  );

  await writeFile(session, `${cart.join('\n')}\n`);

  for (const [folder, title, minutes] of [
    ['shop', 'Order summary', 12],
    ['shop', 'Product filters', 130],
    ['shop', 'Fix tax calculation', 300],
    ['shop', 'Stock alerts', 330],
    ['shop', 'Delivery dates', 360],
    ['payments', 'Refunds', 450],
    ['design-system', 'Buttons', 900],
    ['docs', 'Quick start', 1600],
  ] as const) {
    const id = `00000000-0000-4000-8000-${String(minutes).padStart(12, '0')}`;
    const timestamp = new Date(now - minutes * 60_000);

    const header = {
      type: 'session',
      version: 3,
      id,
      timestamp,
      cwd: path.join(home, 'git', folder),
    };

    const name = {type: 'session_info', name: title, id: '00000001', parentId: null, timestamp};

    await writeFile(
      path.join(saved, `${id}.jsonl`),
      `${JSON.stringify(header)}\n${JSON.stringify(name)}\n`,
    );
  }

  await mkdir(directory, {recursive: true, mode: 0o700});
  await writeFile(path.join(directory, 'changes.json'), JSON.stringify(files));
  await writeFile(path.join(directory, 'reads.json'), JSON.stringify(reads));

  return ['--session', session];
};

// the screenshot font has no mathematical minus sign
const normalize = (text: string): string => text.replaceAll('−', '-');

export default [
  {
    cols: 150,
    rows: 20,
    steps: [['Edits ×', '\u001B[D']],
    marker: 'Product filters',
    project: 'git/shop',
    setup,
    normalize,
  },
];
