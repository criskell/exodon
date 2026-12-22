import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bytecodeHelp, deoptReason } from '../web/src/data/lab.ts';
import { openReader } from './support/reader.ts';

const DONE = '#lab:not([aria-busy="true"]) :is(#lab-time:not(:empty), .fail)';

test('the lab tells how the example climbs the tiers and why it falls back', async t => {
  const { page } = await openReader(t, '/run');
  page.setDefaultTimeout(15000);
  await page.evaluate(() => localStorage.removeItem('lab'));
  await page.reload();
  await page.waitForSelector(DONE);
  if (await page.isVisible('.fail')) return t.skip('this clone has no d8 build');
  assert.match((await page.textContent('#lab-time')) ?? '', /^\d{1,3}(\.\d{3})* ms$/);
  assert.equal((await page.textContent('#lab-print'))?.trim(), 'a1');

  const add = page.locator('.lab-fn[data-fn="add"]');
  assert.equal(await add.locator('.lab-path svg').getAttribute('aria-label'), 'Ignition → Maglev → TurboFan → Desotimizou');
  assert.match((await add.locator('.px-node').nth(1).locator('.px-sub').textContent()) ?? '', /^\d+(,\d+)? ms$/);
  assert.equal(await add.locator('.px-node.hot .px-title').textContent(), 'TurboFan');
  const fall = (await add.locator('.lab-fall').textContent()) ?? '';
  assert.ok(fall.includes(deoptReason('not a Smi')!), fall);
  assert.match((await add.locator('.lab-fall a.lab-reason').getAttribute('href')) ?? '', /deoptimize-reason\.h#L\d+$/);
  assert.deepEqual(await page.locator('.lab-fn').evaluateAll(l => l.map(x => (x as HTMLElement).dataset.fn)), ['add', '']);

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
  assert.equal(await count.locator('.px-sub', { hasText: /^OSR · / }).count(), 1);
  assert.equal(await page.getAttribute('#lab-example [data-example="osr"]', 'aria-pressed'), 'true');
  assert.ok(await count.locator('.lab-graph .px-wire.back').count());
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
  await page.waitForFunction(() => document.querySelector('#lab-print')?.textContent?.trim() === 'hr/');
  assert.equal(await page.locator('.lab-fn h2 code').count(), 0);
  await page.evaluate(() => localStorage.removeItem('lab'));
});

test('/lab opens the lab too', async t => {
  const { page } = await openReader(t, '/lab');
  await page.waitForSelector(DONE);
});

test('the sidebar index jumps to a function and follows the scroll', async t => {
  const { page } = await openReader(t, '/lab');
  page.setDefaultTimeout(15000);
  await page.evaluate(() => {
    localStorage.lab = 'function add(a, b) { return a + b; }\nfunction mul(a, b) { return a * b; }\nfor (let i = 0; i < 300000; i++) { add(i, 1); mul(i, 2); }\nprint(add(1, 2));\n';
  });
  await page.reload();
  await page.waitForSelector(DONE);
  if (await page.isVisible('.fail')) return t.skip('this clone has no d8 build');
  assert.deepEqual(await page.locator('#lab-toc strong').allTextContents(), ['Código', 'add', 'mul', 'Script']);
  await page.locator('#lab-toc button[data-to="fn-mul"]').click();
  await page.waitForSelector('#lab-toc button.on[data-to="fn-mul"]');
  await page.locator('#lab-toc button[data-to="lab-top"]').click();
  await page.waitForSelector('#lab-toc button.on[data-to="lab-top"]');
  assert.equal(new URL(page.url()).pathname, '/lab');
  await page.evaluate(() => localStorage.removeItem('lab'));
});
