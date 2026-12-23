import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SERVER, V8 } from './support/config.ts';

interface Use {
  path: string;
  line: number;
  how: 'read' | 'write' | 'call';
}

const HEAP = 'v8/src/heap/heap.h';
const lineOf = (path: string, text: string) =>
  readFileSync(`${V8}/${path.replace(/^v8\//, '')}`, 'utf8')
    .split('\n')
    .findIndex(l => l.includes(text)) + 1;

test('uses of a field tell writes from reads', async t => {
  const line = lineOf(HEAP, 'GCEpoch gc_count_ = kInitialGCEpoch;');
  const response = await fetch(`${SERVER}/api/refs?${new URLSearchParams({ name: 'gc_count_', path: HEAP, line: String(line), col: '10' })}`);
  const refs = (await response.json()) as { total: number; writes: number; uses: Use[] } | null;
  if (!refs) return t.skip('this clone has no exact index');
  const bump = lineOf('v8/src/heap/heap.cc', 'gc_count_ = GCEpoch(gc_count_.value() + 1);');
  const at = refs.uses.filter(u => u.path === 'v8/src/heap/heap.cc' && u.line === bump).map(u => u.how);
  assert.deepEqual(at.sort(), ['read', 'write']);
  assert.ok(refs.writes >= 2 && refs.writes < refs.total);
  assert.ok(refs.uses.some(u => u.how === 'read'));
});
