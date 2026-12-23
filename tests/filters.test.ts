import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SERVER } from './support/config.ts';
import { openReader } from './support/reader.ts';

interface Hits {
  total: number;
  files: { path: string; hits: [number, number, number, string][] }[];
}

const search = async (params: Record<string, string>): Promise<Hits> => (await fetch(`${SERVER}/api/search?${new URLSearchParams(params)}`)).json();
const lines = (hits: Hits) => hits.files.flatMap(f => f.hits.map(h => h[3].trim()));

const NAME = 'TryBuildPolymorphicPropertyAccess';

test('file and -file pick paths the way Code Search does', async () => {
  const hits = await search({ q: 'BuildCheckSmi file:maglev -file:arm64' });
  assert.ok(hits.total > 0);
  assert.ok(hits.files.every(f => f.path.includes('maglev') && !f.path.includes('arm64')));
});

test('file reaches build files outside src', async () => {
  const hits = await search({ q: 'V8_ENABLE_WEBASSEMBLY file:^BUILD.gn$' });
  assert.deepEqual(
    hits.files.map(f => f.path),
    ['v8/BUILD.gn'],
  );
});

test('lang and case narrow the matches', async () => {
  const torque = await search({ q: 'lang:torque SmiUntag' });
  assert.ok(torque.total > 0 && torque.files.every(f => f.path.endsWith('.tq')));
  const [lower, exact] = await Promise.all([search({ q: 'kinvalid file:maglev-ir' }), search({ q: 'kinvalid case:yes file:maglev-ir' })]);
  assert.ok(lower.total > 0);
  assert.equal(exact.total, 0);
});

test('an unknown language is explained', async () => {
  const response = await fetch(`${SERVER}/api/search?${new URLSearchParams({ q: 'x lang:cobol' })}`);
  assert.equal(response.status, 400);
  assert.match(await response.text(), /lang:cobol/);
});

test('only calls leaves out the declaration and the definition', async () => {
  const all = await search({ q: NAME });
  const calls = await search({ q: NAME, only: 'calls' });
  assert.ok(calls.total > 0 && calls.total < all.total);
  assert.ok(lines(calls).every(line => !line.startsWith('MaybeReduceResult')));
});

test('only definitions finds the body', async () => {
  const defs = await search({ q: NAME, only: 'defs' });
  assert.deepEqual(
    defs.files.map(f => f.path),
    ['v8/src/maglev/maglev-graph-builder.cc'],
  );
  assert.match(lines(defs)[0], /MaglevGraphBuilder::TryBuildPolymorphicPropertyAccess/);
});

test('only comments and only code split the matches', async () => {
  const params = { q: 'deopt', path: 'v8/src/maglev/maglev-graph-builder.cc' };
  const [all, comments, code] = await Promise.all([search(params), search({ ...params, only: 'comments' }), search({ ...params, only: 'code' })]);
  assert.ok(comments.total > 0 && code.total > 0);
  assert.ok(lines(comments).every(line => line.includes('//') || line.startsWith('*') || line.startsWith('/*')));
  assert.ok(comments.total < all.total && code.total < all.total);
});

test('within keeps the matches inside functions with that name', async () => {
  const hits = await search({ q: 'EmitUnconditionalDeopt', path: 'v8/src/maglev/', within: 'Visit' });
  const everywhere = await search({ q: 'EmitUnconditionalDeopt', path: 'v8/src/maglev/' });
  assert.ok(hits.total > 0 && hits.total < everywhere.total);
});

test('the search page restores and applies its filters', async t => {
  const reader = await openReader(t, `/search?q=${NAME}&only=calls`);
  const { page } = reader;
  await page.waitForSelector('#s-only button[data-only="calls"][aria-pressed="true"]');
  await page.waitForFunction(() => document.querySelectorAll('#lines .hit').length === 1);

  await page.click('#s-only button[data-only="defs"]');
  await reader.waitForText('#lines .hit', 'MaglevGraphBuilder::');
});

test('typed prefixes become filters', async t => {
  const reader = await openReader(t, '/search?q=map');
  const { page } = reader;
  await page.fill('#q', 'calls:EmitUnconditionalDeopt in:Visit');
  await page.waitForSelector('#s-only button[data-only="calls"][aria-pressed="true"]');
  await page.waitForFunction(() => document.querySelector<HTMLInputElement>('#s-within')?.placeholder.includes('in:Visit'));
});
