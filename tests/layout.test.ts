import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PHONE } from './support/config.ts';
import { openReader } from './support/reader.ts';

test('nothing overflows on a phone', async t => {
  for (const url of ['/', '/v8/src/objects/map.h']) {
    const reader = await openReader(t, url, PHONE);
    assert.ok(await reader.fitsViewport(), url);
  }
});

test('the sidebar opens as a drawer on a phone', async t => {
  const { page } = await openReader(t, '/', PHONE);
  assert.ok(!(await page.isVisible('#side')));
  await page.click('#toggle');
  assert.ok(await page.isVisible('#side'));
});

test('the theme button changes the colours', async t => {
  for (const url of ['/', '/v8/src/objects/map.h']) {
    const { page } = await openReader(t, url);
    const background = () => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
    const before = await background();
    await page.click('#theme');
    await page.waitForFunction(before => getComputedStyle(document.documentElement).backgroundColor !== before, before);
  }
});
