import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openReader } from './support/reader.ts';

test('every journey shows the four tiers', async t => {
  const reader = await openReader(t, '/v8');
  const { page } = reader;
  const figures = page.locator('#journey figure');
  assert.equal(await figures.count(), 4);

  for (const bytecode of await page.evaluate(() => JOURNEYS.filter(j => j[2] === 'v8').map(([, name]) => name))) {
    await page.click(`[data-journey=${bytecode}]`);
    await reader.waitForText('#journey .lead a', bytecode);
    assert.equal(await figures.count(), 4, bytecode);
  }
});

test('names inside an excerpt are links', async t => {
  const { page } = await openReader(t, '/v8');
  await page.click('[data-journey=Add]');
  await page.click('#journey figure i.t7');
  await page.waitForFunction(() => location.pathname !== '/v8');
});

test('suggested files of every stage exist', async t => {
  const { page } = await openReader(t, '/v8');
  const missing = await page.evaluate(() => STAGES.flatMap(([, , files]) => files).filter(path => (path.startsWith('v8/') || app.set.has('linux/Makefile')) && !app.set.has(path)));
  assert.deepEqual(missing, []);
});
