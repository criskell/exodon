import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SERVER } from './support/config.ts';

interface Blame {
  commits: { hash: string; author: string; time: number; summary: string; review: string }[];
  lines: [number, number][];
  whole: boolean;
}

const blame = async (path: string, from: number, to: number): Promise<Blame> => (await fetch(`${SERVER}/api/blame?${new URLSearchParams({ path, from: String(from), to: String(to) })}`)).json();

test('each line names the commit that last changed it, with its review', async () => {
  const { commits, lines } = await blame('v8/src/objects/map.h', 1, 40);
  assert.equal(lines.length, 40);
  assert.deepEqual(
    lines.map(l => l[0]),
    Array.from({ length: 40 }, (_, i) => i + 1),
  );
  assert.ok(lines.every(([, i]) => commits[i]?.hash.length === 40));
  assert.ok(commits.some(c => c.review.startsWith('https://chromium-review.googlesource.com/')));
  assert.ok(commits.every(c => c.author && c.summary && c.time > 0));
});

test('a file that does not exist is refused', async () => {
  const response = await fetch(`${SERVER}/api/blame?path=src/nope.cc&from=1&to=2`);
  assert.equal(response.status, 404);
});

interface Change {
  hash: string;
  summary: string;
  review: string;
  time: number;
  added: number;
  removed: number;
  path: string;
}

const log = async (path: string, skip = 0): Promise<Change[]> => (await fetch(`${SERVER}/api/log?${new URLSearchParams({ path, skip: String(skip) })}`)).json();

test('a file log lists its commits newest first, with sizes and reviews', async () => {
  const changes = await log('v8/src/maglev/maglev-ir.h');
  assert.equal(changes.length, 100);
  assert.ok(changes.every((c, i) => i === 0 || c.time <= changes[i - 1].time));
  assert.ok(changes.every(c => c.hash.length === 40 && c.added + c.removed > 0));
  assert.ok(changes.some(c => c.review.startsWith('https://chromium-review.googlesource.com/')));
  const next = await log('v8/src/maglev/maglev-ir.h', 100);
  assert.ok(next.length > 0 && next[0].hash !== changes[0].hash);
});

test('a diff shows what one commit changed in the file', async () => {
  const [change] = await log('v8/src/maglev/maglev-ir.h');
  const diff = await (await fetch(`${SERVER}/api/diff?${new URLSearchParams({ path: 'v8/src/maglev/maglev-ir.h', hash: change.hash })}`)).text();
  assert.match(diff, /^diff --git a\/src\/maglev\/maglev-ir\.h/);
  assert.equal(diff.split('\n').filter(l => l.startsWith('+') && !l.startsWith('+++')).length, change.added);
});

test('only a commit hash is passed to git', async () => {
  const response = await fetch(`${SERVER}/api/diff?${new URLSearchParams({ path: 'v8/src/maglev/maglev-ir.h', hash: '--output=/tmp/x' })}`);
  assert.equal(response.status, 400);
});

test('a file can be read as it was at an older commit', async () => {
  const changes = await log('v8/src/maglev/maglev-ir.h');
  const old = changes[50].hash;
  const read = async (rev: string) => fetch(`${SERVER}/api/file?${new URLSearchParams({ path: 'v8/src/maglev/maglev-ir.h', rev })}`);
  const [then, now] = await Promise.all([read(old), fetch(`${SERVER}/api/file?path=src/maglev/maglev-ir.h`)]);
  assert.equal(then.status, 200);
  const [a, b] = [Buffer.from(await then.arrayBuffer()), Buffer.from(await now.arrayBuffer())];
  assert.notDeepEqual(a, b);
  assert.match(a.subarray(8, 8 + a.readUInt32LE(0)).toString(), new RegExp(`"rev":"${old}"`));
  for (const rev of ['HEAD', '--output=x', `${old}:../x`]) assert.equal((await read(rev)).status, 404);
});
