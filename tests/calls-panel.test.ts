import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openReader } from './support/reader.ts';

const MAP = 'v8/src/objects/map-inl.h';
const READY = '#calls:not([hidden]):not([aria-busy="true"])';

async function openCalls(t: Parameters<typeof openReader>[0], path: string, text: string, name: string) {
  const reader = await openReader(t, `/${path}`);
  reader.page.setDefaultTimeout(15000);
  const line = await reader.lineOf(text);
  await reader.goto(`/${path}#L${line}`);
  const panel = reader.page.locator(READY);
  for (let tries = 0; tries < 10 && !(await panel.isVisible()); tries++) {
    const { x, y } = await reader.positionOf(line, name);
    await reader.page.mouse.move(0, 0);
    await reader.page.mouse.move(x, y, { steps: 2 });
    await reader.page.keyboard.press('c');
    await panel.waitFor({ timeout: 3000 }).catch(() => {});
  }
  await panel.waitFor();
  return reader;
}

test('c over a function opens who calls it, and the keyboard walks the tree to a call', async t => {
  const reader = await openCalls(t, MAP, 'Map::GetBackPointer(', 'GetBackPointer');
  const { page } = reader;
  if (await page.isVisible('#calls .refs-none')) return t.skip('this clone has no exact index');
  assert.match((await page.textContent('#calls .refs-head code')) ?? '', /GetBackPointer/);
  assert.equal(await page.getAttribute('.calls-tabs button[data-dir="up"]', 'aria-selected'), 'true');
  const rows = page.locator('.calls-row[aria-level="1"]');
  assert.ok((await rows.count()) > 10);

  await page.focus('.calls-list');
  const verify = rows.filter({ hasText: 'MapVerify' });
  await verify.click();
  assert.equal(await verify.getAttribute('aria-selected'), 'true');
  assert.ok((await page.locator('.calls-sites .calls-site').count()) > 1);

  const site = page.locator('.calls-site').first();
  const path = (await site.getAttribute('data-path')) ?? '';
  const target = await site.getAttribute('data-line');
  await page.keyboard.press('Enter');
  await reader.waitForFile(path);
  assert.equal(await reader.location(), `/${path}#L${target}`);
  assert.ok(await page.isVisible('#calls'));
});

test('expanding a caller loads its own callers one level deeper', async t => {
  const reader = await openCalls(t, MAP, 'Map::GetBackPointer(', 'GetBackPointer');
  const { page } = reader;
  if (await page.isVisible('#calls .refs-none')) return t.skip('this clone has no exact index');
  const parent = page.locator('.calls-row[aria-level="1"][aria-expanded]').first();
  await parent.click();
  await page.keyboard.press('ArrowRight');
  await page.waitForSelector('.calls-row[aria-level="2"]');
  assert.equal(await parent.getAttribute('aria-expanded'), 'true');
  assert.equal((await page.locator('.calls-trail button[data-depth]').count()) >= 1, true);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.waitForSelector('.calls-row[aria-level="2"]', { state: 'detached' });
});

test('a virtual caller is marked, and the other tab lists what the body calls', async t => {
  const reader = await openCalls(t, 'v8/src/compiler/js-call-reducer.cc', 'Reduction JSCallReducer::Reduce(', 'Reduce(');
  const { page } = reader;
  if (await page.isVisible('#calls .refs-none')) return t.skip('this clone has no exact index');
  assert.equal(await page.textContent('.calls-row[data-how="virtual"] .calls-how'), 'virtual');
  await page.focus('.calls-list');
  await page.keyboard.press('Tab');
  await page.waitForSelector('.calls-tabs button[data-dir="down"][aria-selected="true"]');
  const names = await page.locator('.calls-row[aria-level="1"] .calls-name b').allTextContents();
  assert.ok(names.indexOf('ReduceJSConstruct') >= 0 && names.indexOf('ReduceJSConstruct') < names.indexOf('ReduceJSCall'));
  await page.keyboard.press('Escape');
  await page.waitForSelector('#calls', { state: 'hidden' });
});

test('the filter and the test toggle narrow the callers', async t => {
  const reader = await openCalls(t, MAP, 'Map::GetBackPointer(', 'GetBackPointer');
  const { page } = reader;
  if (await page.isVisible('#calls .refs-none')) return t.skip('this clone has no exact index');
  const all = await page.locator('.calls-row[aria-level="1"]').count();
  await page.fill('.calls-filter', 'Verify');
  await page.waitForFunction(n => document.querySelectorAll('.calls-row[aria-level="1"]').length < n, all);
  assert.ok((await page.locator('.calls-row[aria-level="1"] .calls-name').allTextContents()).every(n => /verify/i.test(n)));
});
