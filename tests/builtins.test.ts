import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openReader } from './support/reader.ts';

const PATH = 'v8/src/base/compiler-specific.h';
const USES = `/symbol/__attribute__?path=${encodeURIComponent(PATH)}&line=16`;

test('clicking a compiler builtin pins its lesson instead of leaving the file', async t => {
  const reader = await openReader(t, `/${PATH}`);
  const line = await reader.lineOf('#define V8_ALLOW_UNUSED __attribute__((unused))');
  await reader.goto(`/${PATH}#L${line}`);
  await reader.hoverUntil(line, '__attribute__', '#card.teaching:not([hidden]) .lesson-head code');
  const { x, y } = await reader.positionOf(line, '__attribute__');
  await reader.page.mouse.click(x, y);
  await reader.page.waitForSelector('#card.teaching.pinned:not([hidden])');
  assert.match((await reader.page.textContent('#card .lesson-head code')) ?? '', /__attribute__/);
  assert.equal(await reader.location(), `/${PATH}#L${line}`);
  await reader.page.keyboard.press('Escape');
  await reader.page.waitForSelector('#card.pinned', { state: 'hidden' });
});

test('the uses page leads back, lists its files and walks the uses with the keyboard', async t => {
  const reader = await openReader(t, USES);
  const { page } = reader;
  page.setDefaultTimeout(15000);
  await page.waitForSelector('.uses-index button');
  assert.match((await page.textContent('#page .origin')) ?? '', /compiler-specific\.h:16/);
  assert.ok(await page.isVisible('.lesson-lead'));
  assert.ok((await page.locator('.uses-index button').count()) > 1);

  const before = await page.locator('.hit').count();
  await page.fill('#uses-filter', 'unused');
  await page.waitForFunction(before => document.querySelectorAll('.use-group:not([hidden]) .hit').length < before, before);

  await page.fill('#uses-filter', '');
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('j');
  await page.waitForSelector('.hit.current');
  await page.waitForSelector('.uses-index .on');

  await page.keyboard.press('Escape');
  await reader.waitForFile(PATH);
});
