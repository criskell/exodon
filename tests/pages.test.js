import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openReader } from './support/reader.js';

test('a folder lists its files, with or without the trailing slash', async t => {
  for (const url of ['/src/maglev/', '/src/maglev']) {
    const { page } = await openReader(t, url);
    assert.equal(await page.textContent('#page h1'), 'maglev');
    assert.ok(await page.locator('.names li').count() > 20);
  }
});

test('the bytecode page lists every bytecode', async t => {
  const { page } = await openReader(t, '/bytecodes');
  assert.ok(await page.locator('.names a').count() > 150);
});

test('a plain symbol shows its definitions and uses', async t => {
  const { page } = await openReader(t, '/symbol/Scavenge');
  assert.ok(await page.locator('#page figure').count() > 0);
  assert.ok(await page.locator('.hit').count() > 0);
});

test('a missing file says so', async t => {
  const { page } = await openReader(t, '/src/nope.cc');
  assert.match(await page.textContent('#page h1'), /não encontrado/);
});
