import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SERVER } from './support/config.ts';

interface Hits {
  total: number;
  files: { path: string; hits: [number, number, number, string][] }[];
}

const search = async (params: Record<string, string>): Promise<Hits> => (await fetch(`${SERVER}/api/search?${new URLSearchParams(params)}`)).json();
const lines = (hits: Hits) => hits.files.flatMap(f => f.hits.map(h => h[3].trim()));

const NAME = 'TryBuildPolymorphicPropertyAccess';

test('only calls leaves out the declaration and the definition', async () => {
  const all = await search({ q: NAME });
  const calls = await search({ q: NAME, only: 'calls' });
  assert.ok(calls.total > 0 && calls.total < all.total);
  assert.ok(lines(calls).every(line => !line.startsWith('MaybeReduceResult')));
});

test('only definitions finds the body', async () => {
  const defs = await search({ q: NAME, only: 'defs' });
  assert.deepEqual(defs.files.map(f => f.path), ['src/maglev/maglev-graph-builder.cc']);
  assert.match(lines(defs)[0], /MaglevGraphBuilder::TryBuildPolymorphicPropertyAccess/);
});

test('only comments and only code split the matches', async () => {
  const params = { q: 'deopt', path: 'src/maglev/maglev-graph-builder.cc' };
  const [all, comments, code] = await Promise.all([search(params), search({ ...params, only: 'comments' }), search({ ...params, only: 'code' })]);
  assert.ok(comments.total > 0 && code.total > 0);
  assert.ok(lines(comments).every(line => line.includes('//') || line.startsWith('*') || line.startsWith('/*')));
  assert.ok(comments.total < all.total && code.total < all.total);
});

test('within keeps the matches inside functions with that name', async () => {
  const hits = await search({ q: 'EmitUnconditionalDeopt', path: 'src/maglev/', within: 'Visit' });
  const everywhere = await search({ q: 'EmitUnconditionalDeopt', path: 'src/maglev/' });
  assert.ok(hits.total > 0 && hits.total < everywhere.total);
});
