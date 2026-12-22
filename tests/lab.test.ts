import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openReader } from './support/reader.ts';

const DONE = '#lab-out:not([aria-busy="true"]) .lab-status';

test('the lab runs the example and shows every tier of each function', async t => {
  const { page } = await openReader(t, '/run');
  await page.waitForSelector(DONE);
  if (await page.isVisible('.lab-status.fail')) return t.skip('this clone has no d8 build');
  assert.match((await page.textContent('.lab-status')) ?? '', /^Rodou em \d{1,3}(\.\d{3})* ms\.$/);
  assert.equal((await page.textContent('.lab-print pre'))?.trim(), 'a1');

  const add = page.locator('.lab-fn').filter({ has: page.locator('header h3 code', { hasText: /^add$/ }) });
  assert.equal(await add.locator('.lab-track li.on').count(), 3);
  assert.match((await add.locator('.lab-track li.back').textContent()) ?? '', /^1 desotimiza/);
  assert.equal(await add.locator('details.lab-code.k-bytecode').getAttribute('open'), '');
  assert.match((await add.locator('li.deopt a.reason').getAttribute('href')) ?? '', /deoptimize-reason\.h#L\d+$/);
  assert.equal(
    await add
      .locator('details.k-bytecode pre a', { hasText: /^Ldar$/ })
      .first()
      .getAttribute('href'),
    '/symbol/Ldar',
  );
  assert.match((await page.locator('.lab-fn').last().locator('header h3').textContent()) ?? '', /Código de topo/);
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
  assert.equal(await page.locator('.lab-fn header h3 code').count(), 0);
  await page.evaluate(() => localStorage.removeItem('lab'));
});

test('/lab opens the lab too', async t => {
  const { page } = await openReader(t, '/lab');
  await page.waitForSelector(DONE);
});
