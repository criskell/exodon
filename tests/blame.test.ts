import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openReader } from './support/reader.ts';

test('history mode names the commit of each line and links its review', async t => {
  const reader = await openReader(t, '/src/objects/map.h#L400');
  const { page } = reader;
  page.setDefaultTimeout(20000);
  await page.keyboard.press('h');
  await page.waitForSelector('#history[aria-pressed="true"]');
  const first = page.locator('.block .blame i[data-l="400"], .block .blame i[data-l]:not(.same):not(.wait)').last();
  await first.waitFor();
  assert.ok((await first.locator('b').textContent())?.trim());

  await first.scrollIntoViewIfNeeded();
  const box = (await first.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + box.height / 2);
  await page.mouse.move(box.x + 24, box.y + box.height / 2, { steps: 2 });
  await page.waitForSelector('#card.committed:not([hidden]) .commit-sum');
  assert.match((await page.textContent('#card .commit-links code')) ?? '', /^[0-9a-f]{11}$/);
  const links = await page.locator('#card .commit-links a').evaluateAll(as => as.map(a => (a as HTMLAnchorElement).href));
  assert.ok(links.some(href => href.includes('/v8/v8/commit/')));

  await page.keyboard.press('h');
  await page.waitForSelector('.block .blame', { state: 'detached' });
});
