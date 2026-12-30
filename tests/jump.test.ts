import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openReader } from './support/reader.ts';

const IC = 'v8/src/ic/ic.cc';

test('typing a number in a file previews the line, Enter goes there and back returns', async t => {
  const reader = await openReader(t, `/${IC}#L300`);
  const { page } = reader;
  const before = await page.evaluate(() => scrollY);
  await page.keyboard.type('1200');
  assert.equal(await page.inputValue('#jump-input'), '1200');
  assert.deepEqual(await page.evaluate(() => view.range), [1200, 1200]);
  assert.notEqual(await page.evaluate(() => scrollY), before);
  assert.equal(await reader.location(), `/${IC}#L300`);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => location.hash === '#L1200' && $('jump')?.hidden);
  await page.goBack();
  await page.waitForFunction(before => location.hash === '#L300' && scrollY === before, before);
});

test('Escape returns to where the reading was', async t => {
  const { page } = await openReader(t, `/${IC}#L300`);
  const before = await page.evaluate(() => scrollY);
  await page.keyboard.type('1200');
  await page.keyboard.press('Escape');
  assert.ok(await page.isHidden('#jump'));
  assert.equal(await page.evaluate(() => scrollY), before);
  assert.deepEqual(await page.evaluate(() => view.range), [300, 300]);
});

test('colon and Ctrl G take ranges and steps, never past the end', async t => {
  const reader = await openReader(t, `/${IC}#L300`);
  const { page } = reader;
  const jump = async (key: string, text: string, hash: string) => {
    await page.keyboard.press(key);
    await page.keyboard.type(text);
    await page.keyboard.press('Enter');
    await page.waitForFunction(hash => location.hash === hash, hash);
  };
  await jump(':', '120-130', '#L120-L130');
  await jump('Control+g', '+50', '#L170');
  await jump(':', '-20', '#L150');
  await jump(':', '99999999', `#L${await page.evaluate(() => view.file!.lines.length)}`);
});
