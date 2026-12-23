import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SERVER, V8 } from './support/config.ts';
import { openReader } from './support/reader.ts';

const TIME = 'v8/src/base/platform/time.cc';

async function deadOf(path: string): Promise<[number, number][]> {
  const raw = new Uint8Array(await (await fetch(`${SERVER}/api/file?${new URLSearchParams({ path })}`)).arrayBuffer());
  const size = new DataView(raw.buffer).getUint32(0, true);
  return JSON.parse(new TextDecoder().decode(raw.subarray(8, 8 + size))).dead;
}

const lineOf = (path: string, text: string) =>
  readFileSync(`${V8}/${path.replace(/^v8\//, '')}`, 'utf8')
    .split('\n')
    .findIndex(l => l.includes(text)) + 1;
const inside = (dead: [number, number][], line: number) => dead.some(([a, b]) => a <= line && line <= b);

test('branches no build compiles are listed as dead, and the ones it does are not', async t => {
  const dead = await deadOf(TIME);
  if (!dead.length) return t.skip('this clone has no exact index');
  assert.ok(inside(dead, lineOf(TIME, 'ticks = (gethrtime() / Time::kNanosecondsPerMicrosecond);')));
  assert.ok(inside(dead, lineOf(TIME, 'ticks = zx_clock_get_monotonic()')));
  assert.ok(!inside(dead, lineOf(TIME, 'ticks = ClockNow(CLOCK_MONOTONIC);')));
  assert.ok(!inside(dead, lineOf(TIME, 'return TimeTicks(ticks + 1);')));
});

test('a file no build compiles has nothing marked dead', async () => {
  assert.deepEqual(await deadOf('v8/src/base/platform/platform-freebsd.cc'), []);
});

test('the reader dims what no build compiles and the header jumps between those parts', async t => {
  const reader = await openReader(t, `/${TIME}`);
  const { page } = reader;
  if (!(await page.isVisible('#dead-lines'))) return t.skip('this clone has no exact index');
  assert.match((await page.textContent('#dead-lines')) ?? '', /^\d+ linhas fora de build$/);
  const solaris = lineOf(TIME, 'ticks = (gethrtime() / Time::kNanosecondsPerMicrosecond);');
  const posix = lineOf(TIME, 'ticks = ClockNow(CLOCK_MONOTONIC);');
  assert.ok(await page.evaluate(line => isDead(view.file!, line), solaris));
  assert.ok(!(await page.evaluate(line => isDead(view.file!, line), posix)));
  const before = await page.evaluate(() => scrollY);
  await page.click('#dead-lines');
  await page.waitForFunction(before => scrollY !== before, before);
});
