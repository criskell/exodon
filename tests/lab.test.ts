import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bytecodeHelp, deoptReason } from '../web/src/data/lab.ts';
import { openReader } from './support/reader.ts';

const DONE = '#lab-out:not([aria-busy="true"]) .lab-status';

test('the lab tells how the example climbs the tiers and why it falls back', async t => {
  const { page } = await openReader(t, '/run');
  page.setDefaultTimeout(15000);
  await page.evaluate(() => localStorage.removeItem('lab'));
  await page.reload();
  await page.waitForSelector(DONE);
  if (await page.isVisible('.lab-status.fail')) return t.skip('this clone has no d8 build');
  assert.match((await page.textContent('.lab-status')) ?? '', /^Rodou em \d{1,3}(\.\d{3})* ms\.$/);
  assert.equal((await page.textContent('.lab-print pre'))?.trim(), 'a1');

  const add = page.locator('.lab-fn[data-fn="add"]');
  assert.deepEqual(await add.locator('.lab-track li').evaluateAll(l => l.map(x => (x as HTMLElement).dataset.tier)), ['ignition', 'maglev', 'turbofan']);
  assert.equal(await add.locator('.lab-track li.top').getAttribute('data-tier'), 'turbofan');
  assert.match((await add.locator('.lab-story li.up').first().textContent()) ?? '', /^Ficou quente e foi otimizada pelo Maglev em \d+(,\d+)? ms\.$/);
  const fall = (await add.locator('.lab-story li.down').textContent()) ?? '';
  assert.ok(fall.includes(deoptReason('not a Smi')!), fall);
  assert.match((await add.locator('.lab-story li.down a.lab-reason').getAttribute('href')) ?? '', /deoptimize-reason\.h#L\d+$/);
  assert.match((await page.locator('.lab-fn').last().locator('h3').textContent()) ?? '', /^Script$/);

  const graph = add.locator('.lab-view[data-view="graph"]');
  assert.ok(await graph.isVisible());
  const sum = graph.locator('.g-block .gn', { hasText: 'Int32AddWithOverflow' }).first();
  await sum.hover();
  assert.equal(await graph.locator('.gn.feeds').count(), ((await sum.getAttribute('data-in')) ?? '').split(' ').filter(Boolean).length);
  assert.ok(await graph.locator('.gn.risky .dx').count());

  await add.locator('.lab-views [data-view="bytecode"]').click();
  assert.ok(await graph.isHidden());
  const ldar = add.locator('.lab-view[data-view="bytecode"] a.lab-op', { hasText: /^Ldar$/ }).first();
  assert.equal(await ldar.getAttribute('href'), '/symbol/Ldar');
  await ldar.hover();
  await page.waitForSelector('#card:not([hidden]) .roles-help');
  assert.equal(await page.textContent('#card .roles-help'), bytecodeHelp('Ldar'));
});

test('an example from the menu replaces the code and runs it', async t => {
  const { page } = await openReader(t, '/run');
  page.setDefaultTimeout(15000);
  await page.waitForSelector(DONE);
  if (await page.isVisible('.lab-status.fail')) return t.skip('this clone has no d8 build');
  await page.click('#lab-example [data-example="osr"]');
  await page.waitForFunction(() => document.querySelector('.lab-fn')?.getAttribute('data-fn') === 'count');
  const count = page.locator('.lab-fn[data-fn="count"]');
  assert.match((await count.locator('.lab-story').textContent()) ?? '', /no meio do laço \(OSR\)/);
  assert.equal(await page.getAttribute('#lab-example [data-example="osr"]', 'aria-pressed'), 'true');
  assert.ok(await count.locator('.g-back').count());
  assert.ok(await count.locator('.g-tag.loop').count());
  await page.evaluate(() => localStorage.removeItem('lab'));
});

test('typing in the editor stays there and control enter runs it', async t => {
  const { page } = await openReader(t, '/run');
  await page.waitForSelector(DONE);
  if (await page.isVisible('.lab-status.fail')) return t.skip('this clone has no d8 build');
  await page.fill('#lab-code', '');
  await page.click('#lab-code');
  await page.keyboard.type('print("hr/")');
  assert.equal(await page.inputValue('#lab-code'), 'print("hr/")');
  assert.equal(new URL(page.url()).pathname, '/run');
  await page.keyboard.press('Control+Enter');
  await page.waitForFunction(() => document.querySelector('.lab-print pre')?.textContent?.trim() === 'hr/');
  assert.equal(await page.locator('.lab-fn h3 code').count(), 0);
  await page.evaluate(() => localStorage.removeItem('lab'));
});

test('/lab opens the lab too', async t => {
  const { page } = await openReader(t, '/lab');
  await page.waitForSelector(DONE);
});
