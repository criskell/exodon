import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SERVER } from './support/config.ts';

interface Blame {
  commits: { hash: string; author: string; time: number; summary: string; review: string }[];
  lines: [number, number][];
  whole: boolean;
}

const blame = async (path: string, from: number, to: number): Promise<Blame> =>
  (await fetch(`${SERVER}/api/blame?${new URLSearchParams({ path, from: String(from), to: String(to) })}`)).json();

test('each line names the commit that last changed it, with its review', async () => {
  const { commits, lines } = await blame('src/objects/map.h', 1, 40);
  assert.equal(lines.length, 40);
  assert.deepEqual(lines.map(l => l[0]), Array.from({ length: 40 }, (_, i) => i + 1));
  assert.ok(lines.every(([, i]) => commits[i]?.hash.length === 40));
  assert.ok(commits.some(c => c.review.startsWith('https://chromium-review.googlesource.com/')));
  assert.ok(commits.every(c => c.author && c.summary && c.time > 0));
});

test('a file that does not exist is refused', async () => {
  const response = await fetch(`${SERVER}/api/blame?path=src/nope.cc&from=1&to=2`);
  assert.equal(response.status, 404);
});
