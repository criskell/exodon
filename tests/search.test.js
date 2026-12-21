import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openReader } from './support/reader.js';

test('fuzzy search finds a symbol and Escape returns to the file', async t => {
  const reader = await openReader(t, '/src/heap/heap.cc');
  await reader.page.keyboard.press('Control+p');
  await reader.page.keyboard.type('maggrabui');
  await reader.waitForText('.chosen', 'MaglevGraphBuilder');
  await reader.page.keyboard.press('Escape');
  await reader.waitForFile('src/heap/heap.cc');
});

test('Enter opens the chosen file', async t => {
  const reader = await openReader(t, '/src/heap/heap.cc');
  await reader.page.keyboard.press('/');
  await reader.page.keyboard.type('array-at.tq');
  await reader.waitForText('.chosen', 'array-at.tq');
  await reader.page.keyboard.press('Enter');
  await reader.waitForFile('src/builtins/array-at.tq');
});

test('a pasted GitHub URL opens the file at the line', async t => {
  const reader = await openReader(t, '/src/heap/heap.cc');
  await reader.page.fill('#q', 'https://github.com/v8/v8/blob/main/src/objects/map.h#L254');
  await reader.page.press('#q', 'Enter');
  await reader.waitForFile('src/objects/map.h');
  assert.equal(await reader.location(), '/src/objects/map.h#L254');
});

test('the query is restored from the URL', async t => {
  const { page } = await openReader(t, '/search?q=%3Cb%3E');
  assert.equal(await page.inputValue('#q'), '<b>');
});

test('regular expressions work and report syntax errors', async t => {
  const reader = await openReader(t, '/search?q=map');
  await reader.page.check('#s-re');
  await reader.page.fill('#q', '\\w+_map\\(\\)->is_\\w+');
  await reader.waitForText('#status', 'linhas');
  await reader.page.fill('#q', '((');
  await reader.waitForText('#status', 'inválida');
});

test('results escape HTML, open the file and survive going back', async t => {
  const reader = await openReader(t, '/search?q=map');
  const { page } = reader;
  await page.fill('#q', 'std::vector<int>');
  await reader.waitForText('#lines mark', 'std::vector<int>');

  await page.click('#lines .hit');
  await page.waitForFunction(() => view.file);
  await page.goBack();
  await reader.waitForPath('/search');
  await page.waitForSelector('#lines .hit');
  assert.equal(await page.inputValue('#q'), 'std::vector<int>');
});

test('results can be narrowed to one layer', async t => {
  const reader = await openReader(t, '/search?q=map');
  await reader.page.fill('#q', 'write barrier');
  await reader.waitForText('#lines mark', 'write barrier');
  await reader.page.click('#spread button');
  assert.equal(await reader.page.locator('#lines h3').count(), 1);
});
