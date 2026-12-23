import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lineIn, openReader, readSource } from './support/reader.ts';

const BUILDER = 'v8/src/maglev/maglev-graph-builder.cc';
const VISIT_LINE = await lineIn(BUILDER, 'MaglevGraphBuilder::VisitGetNamedProperty()');
const VISIT_URL = `/${BUILDER}#L${VISIT_LINE}`;

test('a link to a line opens with that line on screen', async t => {
  const { page } = await openReader(t, VISIT_URL);
  const top = await page.evaluate(line => code.getBoundingClientRect().top + (line - 1) * LINE, VISIT_LINE);
  assert.ok(top > 80 && top < 800, `line is at ${top}px`);
});

test('rendered text matches the source', async t => {
  const { page } = await openReader(t, VISIT_URL);
  const mismatches = await page.evaluate(
    () =>
      [...blocks].filter(([block, element]) => {
        const file = view.file!;
        const start = lineStart(file, block * 64 + 1);
        const end = lineStart(file, block * 64 + 65);
        return element.querySelector('.body pre')!.textContent !== file.text.slice(start, end);
      }).length,
  );
  assert.ok(await page.evaluate(() => blocks.size > 0));
  assert.equal(mismatches, 0);
});

test('measured character width matches the font', async t => {
  const { page } = await openReader(t, VISIT_URL);
  const drift = await page.evaluate(() => {
    const columns = document.querySelector('#canvas i.t7')!.getBoundingClientRect().width / view.char;
    return Math.abs(columns - Math.round(columns));
  });
  assert.ok(drift < 0.02, `drift of ${drift} columns`);
});

test('select all copies the whole file', async t => {
  const reader = await openReader(t, VISIT_URL);
  await reader.page.keyboard.press('Control+a');
  assert.equal(await reader.copySelection(), await readSource(BUILDER));
});

test('dragging while scrolling copies across blocks', async t => {
  const reader = await openReader(t, `/${BUILDER}#L1000`);
  const { mouse } = reader.page;
  const { x, y } = await reader.page.evaluate(() => {
    const box = code.getBoundingClientRect();
    const line = Math.ceil((innerHeight / 2 - box.top) / LINE);
    return { x: box.left + view.gutter + 1, y: box.top + (line + 0.5) * LINE };
  });

  await mouse.move(x, y);
  await mouse.down();
  await mouse.move(x + 60, y + 100, { steps: 4 });
  for (let turn = 0; turn < 6; turn++) {
    const before = await reader.page.evaluate(() => scrollY);
    await mouse.wheel(0, 1500);
    await reader.page.waitForFunction(before => scrollY > before, before);
  }
  await mouse.move(x + 2, y + 200, { steps: 3 });
  await mouse.up();

  const copied = await reader.copySelection();
  assert.ok(copied.split('\n').length > 300);
  assert.ok((await readSource(BUILDER)).includes(copied));
});

test('the enclosing class stays pinned and the outline follows', async t => {
  const { page } = await openReader(t, `/v8/src/maglev/maglev-ir.h#L${(await lineIn('v8/src/maglev/maglev-ir.h', 'class CheckMaps :')) + 25}`);
  await page.waitForSelector('#sticky:not([hidden])');
  assert.match((await page.textContent('#sticky')) ?? '', /CheckMaps/);
  assert.equal(await page.locator('#outline .on').count(), 1);
});

test('filtering the outline jumps to a symbol', async t => {
  const { page } = await openReader(t, '/v8/src/maglev/maglev-ir.h');
  await page.fill('#outline-filter', 'checkmaps');
  await page.locator('#outline .row', { hasText: 'CheckMaps' }).first().click();
  await page.waitForFunction(() => location.hash.startsWith('#L'));
});

test('find in file counts the matches', async t => {
  const { page } = await openReader(t, '/v8/src/objects/map.h#L254');
  await page.keyboard.press('Control+f');
  await page.keyboard.type('instance_size');
  assert.match((await page.textContent('#find-count')) ?? '', /^\d+ de \d+$/);
});

test('the place being read can be copied, and GitHub opens the same lines', async t => {
  const { page } = await openReader(t, '/v8/src/objects/map.h#L254-L260');
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
  await page.click('#copy');
  await page.waitForFunction(() => $('copy')?.textContent === 'Copiado');
  assert.equal(await clipboard(), 'v8/src/objects/map.h:254-260');
  assert.match((await page.getAttribute('#tools .out', 'href')) ?? '', /src\/objects\/map\.h#L254-L260$/);

  await page.keyboard.press('Escape');
  await page.keyboard.press('y');
  await page.waitForFunction(async () => (await navigator.clipboard.readText()) === 'v8/src/objects/map.h');
});

test('question mark lists the shortcuts and Escape closes them', async t => {
  const { page } = await openReader(t, '/v8/src/objects/map.h');
  await page.keyboard.press('?');
  await page.waitForSelector('#keys[open]');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#keys', { state: 'hidden' });
});
