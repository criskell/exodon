import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Page } from 'playwright-core';
import { openReader } from './support/reader.ts';

test('fuzzy search finds a symbol and Escape returns to the file', async t => {
  const reader = await openReader(t, '/v8/src/heap/heap.cc');
  reader.page.setDefaultTimeout(15000);
  await reader.page.keyboard.press('Control+p');
  await reader.page.waitForFunction(() => document.activeElement?.id === 'q');
  await reader.page.keyboard.type('maggrabui');
  await reader.waitForText('.chosen', 'MaglevGraphBuilder');
  await reader.page.keyboard.press('Escape');
  await reader.waitForFile('v8/src/heap/heap.cc');
});

test('Enter opens the chosen file', async t => {
  const reader = await openReader(t, '/v8/src/heap/heap.cc');
  await reader.page.keyboard.press('/');
  await reader.page.waitForFunction(() => document.activeElement?.id === 'q');
  await reader.page.keyboard.type('array-at.tq');
  await reader.waitForText('.chosen', 'array-at.tq');
  await reader.page.keyboard.press('Enter');
  await reader.waitForFile('v8/src/builtins/array-at.tq');
});

test('a pasted GitHub URL opens the file at the line', async t => {
  const reader = await openReader(t, '/v8/src/heap/heap.cc');
  await reader.page.fill('#q', 'https://github.com/v8/v8/blob/main/src/objects/map.h#L254');
  await reader.page.press('#q', 'Enter');
  await reader.waitForFile('v8/src/objects/map.h');
  assert.equal(await reader.location(), '/v8/src/objects/map.h#L254');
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

const chosenLink = async (page: Page) => (await page.getAttribute('.chosen', 'href')) ?? '';

test('a file and line open together, with a preview first', async t => {
  const reader = await openReader(t, '/v8/src/ic/ic.cc');
  const { page } = reader;
  await page.fill('#q', 'heap.cc:300-310');
  await page.waitForFunction(() => document.querySelectorAll('#peek .aim').length === 11);
  await page.press('#q', 'Enter');
  await reader.waitForFile('v8/src/heap/heap.cc');
  assert.equal(await reader.location(), '/v8/src/heap/heap.cc#L300-L310');
});

test('a pasted compiler error leads to its line', async t => {
  const { page } = await openReader(t, '/v8/src/heap/heap.cc');
  await page.fill('#q', '../../src/ic/ic.cc:120:8: error: no member named x');
  await page.waitForSelector('#peek .aim');
  assert.equal(await chosenLink(page), '/v8/src/ic/ic.cc#L120');
});

test('colon and Ctrl G jump to a line of the open file, never past its end', async t => {
  const reader = await openReader(t, '/v8/src/ic/ic.cc');
  const { page } = reader;
  await page.keyboard.press(':');
  await page.keyboard.type('120');
  await page.waitForSelector('#peek .aim');
  await page.keyboard.press('Enter');
  await reader.waitForFile('v8/src/ic/ic.cc');
  assert.equal(await reader.location(), '/v8/src/ic/ic.cc#L120');

  await page.keyboard.press('Control+g');
  await page.keyboard.type('99999999');
  await page.waitForSelector('#peek .aim');
  await page.keyboard.press('Enter');
  await reader.waitForFile('v8/src/ic/ic.cc');
  assert.equal(await reader.location(), `/v8/src/ic/ic.cc#L${await page.evaluate(() => view.file!.lines.length)}`);
});

test('at sign finds a function inside a file', async t => {
  const { page } = await openReader(t, '/v8/src/ic/ic.cc');
  await page.keyboard.press('@');
  await page.keyboard.type('LoadIC::Load');
  await page.waitForFunction(() => document.querySelector('.chosen b')?.textContent === 'Load');
  await page.fill('#q', 'heap.cc@CollectAllGarbage');
  await page.waitForFunction(() => document.querySelector('.chosen b')?.textContent === 'CollectAllGarbage');
  assert.match(await chosenLink(page), /^\/v8\/src\/heap\/heap\.cc#L\d+$/);
});

test('a trailing slash finds folders', async t => {
  const reader = await openReader(t, '/v8/src/ic/ic.cc');
  const { page } = reader;
  await page.fill('#q', 'v8/src/heap/');
  await page.waitForFunction(() => document.querySelector('.chosen')?.getAttribute('href') === '/v8/src/heap/');
  await page.press('#q', 'Enter');
  await reader.waitForPath('/v8/src/heap/');
});

test('an empty search lists recent files and examples that work', async t => {
  const { page } = await openReader(t, '/v8/src/ic/ic.cc');
  await page.click('#q');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('.results b')?.textContent === 'ic.cc');
  await page.click('[data-try="ic.cc:120"]');
  await page.waitForSelector('#peek .aim');
  assert.equal(await page.inputValue('#q'), 'ic.cc:120');
});

test('brackets step between functions', async t => {
  const reader = await openReader(t, '/v8/src/ic/ic.cc#L300');
  const { page } = reader;
  const line = async () => Number((await reader.location()).split('#L')[1]);
  await page.keyboard.press(']');
  await page.waitForFunction(() => location.hash !== '#L300');
  const next = await line();
  assert.ok(next > 300);
  await page.keyboard.press('[');
  await page.waitForFunction(next => location.hash !== `#L${next}`, next);
  assert.ok((await line()) < next);
});

test('ordinary results preview the chosen one and skip loose matches', async t => {
  const { page } = await openReader(t, '/v8/src/ic/ic.cc');
  await page.fill('#q', 'scavenger');
  await page.waitForSelector('#peek .aim');
  const files = await page.locator('.results a[href$=".h"] b, .results a[href$=".cc"] b').allTextContents();
  assert.ok(files.includes('scavenger.cc'));
  assert.ok(files.every(name => /scavenger/i.test(name)));

  const before = await page.textContent('#peek p');
  await page.keyboard.press('ArrowDown');
  await page.waitForFunction(before => document.querySelector('#peek p')?.textContent !== before, before);
});

test('searching a subsystem starts with its essential files', async t => {
  const { page } = await openReader(t, '/v8/src/ic/ic.cc');
  await page.fill('#q', 'turbofan');
  await page.waitForFunction(() => document.querySelector('.chosen b')?.textContent === 'pipeline.cc');
  await page.fill('#q', 'heap');
  await page.waitForFunction(() => document.querySelector('.chosen b')?.textContent === 'heap.cc');
  const folders = await page.locator('.results li:has(nav)').evaluateAll(rows => rows.map(row => new Set([...row.querySelectorAll('a')].map(a => a.pathname.replace(/[^/]+$/, ''))).size));
  assert.ok(folders.length > 0 && folders.every(size => size === 1));
  await page.fill('#q', 'maglev');
  await page.waitForFunction(() => document.querySelector('.chosen b')?.textContent === 'maglev-graph-builder.cc');
  const count = () => page.locator('.results a[href^="/"]').count();
  const before = await count();
  await page.click('#more-files');
  await page.waitForFunction(before => document.querySelectorAll('.results a[href^="/"]').length > before, before);
});
