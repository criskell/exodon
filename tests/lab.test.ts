import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bytecodeHelp, deoptReason } from '../web/src/data/lab.ts';
import { openReader } from './support/reader.ts';

const DONE = '#lab:not([aria-busy="true"]) :is(.lab-side-head, .fail)';

test('the lab tells how the example climbs the tiers and why it falls back', async t => {
  const { page } = await openReader(t, '/run');
  page.setDefaultTimeout(15000);
  await page.evaluate(() => localStorage.removeItem('lab'));
  await page.reload();
  await page.waitForSelector(DONE);
  if (await page.isVisible('.fail')) return t.skip('this clone has no d8 build');
  assert.match((await page.locator('.lab-side-head span').textContent()) ?? '', /^\d{1,3}(\.\d{3})* ms$/);

  const add = page.locator('.lab-fn[data-fn="add"]');
  assert.deepEqual(await add.locator('.lab-track li').evaluateAll(l => l.map(x => (x as HTMLElement).dataset.tier)), ['ignition', 'maglev', 'turbofan']);
  assert.match((await add.locator('.lab-track li[data-tier="maglev"] span').textContent()) ?? '', /^\d+(,\d+)? ms$/);
  const fall = (await add.locator('.lab-fall').textContent()) ?? '';
  assert.ok(fall.includes(deoptReason('not a Smi')!), fall);
  assert.match((await add.locator('.lab-fall a.lab-reason').getAttribute('href')) ?? '', /deoptimize-reason\.h#L\d+$/);
  assert.match((await page.textContent('.lab-note')) ?? '', /Ignition → Maglev → TurboFan · desotimizou/);
  assert.deepEqual(await page.locator('#lab-fns button').allTextContents(), ['add', 'Script']);
  assert.equal(await page.getAttribute('#lab-fns .on', 'data-fn'), 'add');
  assert.equal((await page.textContent('.lab-print'))?.trim(), 'a1');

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
  if (await page.isVisible('.fail')) return t.skip('this clone has no d8 build');
  await page.click('#lab-example [data-example="osr"]');
  await page.waitForFunction(() => document.querySelector('.lab-fn')?.getAttribute('data-fn') === 'count');
  const count = page.locator('.lab-fn[data-fn="count"]');
  assert.equal(await count.locator('.lab-track abbr', { hasText: 'OSR' }).count(), 1);
  assert.equal(await page.getAttribute('#lab-example [data-example="osr"]', 'aria-pressed'), 'true');
  assert.ok(await count.locator('.g-back').count());
  assert.ok(await count.locator('.g-tag.loop').count());
  await page.evaluate(() => localStorage.removeItem('lab'));
});

test('typing in the editor stays there and control enter runs it', async t => {
  const { page } = await openReader(t, '/run');
  await page.waitForSelector(DONE);
  if (await page.isVisible('.fail')) return t.skip('this clone has no d8 build');
  await page.fill('#lab-code', '');
  await page.click('#lab-code');
  await page.keyboard.type('print("hr/")');
  assert.equal(await page.inputValue('#lab-code'), 'print("hr/")');
  assert.equal(new URL(page.url()).pathname, '/run');
  await page.keyboard.press('Control+Enter');
  await page.waitForFunction(() => document.querySelector('.lab-print')?.textContent?.trim() === 'hr/');
  assert.equal(await page.locator('.lab-fn h2 code').count(), 0);
  await page.evaluate(() => localStorage.removeItem('lab'));
});

test('/lab opens the lab too', async t => {
  const { page } = await openReader(t, '/lab');
  await page.waitForSelector(DONE);
});
