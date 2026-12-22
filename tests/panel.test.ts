import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openReader } from './support/reader.ts';

const MAP = 'src/objects/map-inl.h';

test('shift and click lists the uses, grouped by file, and a use opens its line', async t => {
  const reader = await openReader(t, `/${MAP}`);
  const { page } = reader;
  page.setDefaultTimeout(15000);
  const line = await reader.lineOf('GetBackPointer(');
  await reader.goto(`/${MAP}#L${line}`);
  const { x, y } = await reader.positionOf(line, 'GetBackPointer');
  await page.keyboard.down('Shift');
  await page.mouse.click(x, y);
  await page.keyboard.up('Shift');
  await page.waitForSelector('#refs:not([hidden]):not([aria-busy="true"]) .refs-use');
  if (await page.isVisible('.refs-none')) return t.skip('this clone has no exact index');
  assert.equal(await page.textContent('.refs-head code'), 'GetBackPointer');
  assert.ok((await page.locator('.refs-file').count()) > 1);

  const use = page.locator('.refs-use:not(:has(.refs-within:text-is("definição")))').first();
  const path = (await use.getAttribute('data-path')) ?? '';
  const target = await use.getAttribute('data-line');
  await use.click();
  await reader.waitForFile(path);
  assert.equal(await reader.location(), `/${path}#L${target}`);

  await page.keyboard.press('Escape');
  await page.waitForSelector('#refs', { state: 'hidden' });
});

test('a class shows the chain above it and the tree below it', async t => {
  const { page } = await openReader(t, '/symbol/JSObject');
  await page.waitForSelector('#page .lineage-part');
  const chain = await page.locator('#page .lineage-chain a, #page .lineage-chain strong').allTextContents();
  assert.deepEqual(chain.slice(-3), ['HeapObject', 'JSReceiver', 'JSObject']);
  assert.ok((await page.locator('#page ul.lineage-tree li').count()) > 20);
});

test('a function has no hierarchy section', async t => {
  const { page } = await openReader(t, '/symbol/GetBackPointer');
  await page.waitForSelector('#page figure');
  assert.equal(await page.locator('#page .lineage-part').count(), 0);
});
