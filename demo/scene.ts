import {copyFile, mkdir, writeFile} from 'node:fs/promises';
import path from 'node:path';

import type {Change} from '../app/changes.ts';

const files: Change[] = [
  {path: '/work/shop/src/cart/totals.ts', kind: 'M', counts: {added: 14, removed: 6}},
  {path: '/work/shop/src/cart/coupon.ts', kind: 'A', counts: {added: 38, removed: 0}},
  {path: '/work/shop/src/ui/Cart.tsx', kind: 'M', counts: {added: 9, removed: 4}},
  {path: '/work/shop/src/ui/CouponField.tsx', kind: 'A', counts: {added: 26, removed: 0}},
  {path: '/work/shop/tests/cart.test.ts', kind: 'M', counts: {added: 12, removed: 3}},
  {path: '/work/shop/tests/coupon.test.ts', kind: 'A', counts: {added: 45, removed: 0}},
];

const setup = async ({home}: {home: string}): Promise<string[]> => {
  const session = path.join(home, 'session.jsonl');
  const directory = path.join(home, 'pi-ui-sidebar', '00000000-0000-4000-8000-000000000001');
  await copyFile(path.join(import.meta.dirname, 'session.jsonl'), session);
  await mkdir(directory, {recursive: true, mode: 0o700});
  await writeFile(path.join(directory, 'changes.json'), JSON.stringify(files));

  return ['--session', session];
};

// the screenshot font has no mathematical minus sign
const normalize = (text: string): string => text.replaceAll('−', '-');

export default [{cols: 116, rows: 20, marker: 'Changes 6', project: 'git/shop', setup, normalize}];
