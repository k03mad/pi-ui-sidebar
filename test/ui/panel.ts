import assert from 'node:assert/strict';
import {homedir} from 'node:os';
import {test} from 'node:test';

import {
  getCapabilities,
  setCapabilities,
  stripTerminalSequences,
  visibleWidth,
} from '@earendil-works/pi-tui';

import type {History} from '../../app/lib/changes.ts';
import {panel} from '../../app/ui/panel.ts';
import {theme} from '../helpers.ts';

for (const hyperlinks of [true, false]) {
  test(`limits sidebar actions to visible columns with hyperlinks=${hyperlinks}`, t => {
    const caps = getCapabilities();
    t.after(() => setCapabilities(caps));

    const files: History = {
      edits: [
        {path: '/src/a', kind: 'M', counts: {added: 1, removed: 20}},
        {path: '/src/b', kind: 'A', counts: {added: 5, removed: 0}},
        {path: '/src/c', kind: 'M', counts: {added: 0, removed: 1}},
        {path: '/other/d', kind: 'M'},
      ],
      reads: [
        {
          path: `${homedir()}/long_subdirectory_name_inside_the_home_directory/very_long_file_name_that_overflows.ts`,
        },
      ],
    };

    setCapabilities({...caps, hyperlinks});
    const view = panel(files, theme, 28, 20, '>\n');
    assert.equal(view.body.length, 20);
    assert.ok(view.body.every(line => visibleWidth(line) === 28));
    const text = view.body.map(stripTerminalSequences).join('|');
    assert.match(text, /Edits ×.*2 dirs • 4 files.*\+1 −20.*Reads ×.*1 dir • 1 file.*…/u);
    assert.ok(!text.includes('\n'));
    assert.equal(view.clearAt(6, 0), 'edits');
    assert.equal(view.clearAt(0, 0), undefined);
    assert.equal(view.clearAt(6, view.keys.indexOf('reads')), 'reads');
    assert.equal(view.fileAtCounts(26, 2), '/src/a');
    assert.equal(view.fileAtCounts(27, 2), undefined);
    assert.equal(view.fileAtCounts(26, 1), undefined);
  });
}

test('shows a blank line for empty history', () => {
  assert.deepEqual(panel({edits: [], reads: []}, theme, 6, 1, '').body, ['      ']);
});

test('disables count actions when the panel is too narrow', () => {
  const files: History = {
    edits: [
      {path: '/src/a', kind: 'M', counts: {added: 1, removed: 20}},
      {path: '/src/b', kind: 'A', counts: {added: 5, removed: 0}},
      {path: '/src/c', kind: 'M', counts: {added: 0, removed: 1}},
      {path: '/other/d', kind: 'M'},
    ],
    reads: [
      {
        path: `${homedir()}/long_subdirectory_name_inside_the_home_directory/very_long_file_name_that_overflows.ts`,
      },
    ],
  };

  assert.equal(panel(files, theme, 6, 1, '').fileAtCounts(2, 2), undefined);
});
