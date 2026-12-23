import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lineIn, openReader } from './support/reader.ts';

const BUILDER = 'v8/src/maglev/maglev-graph-builder.cc';
const VISIT_LINE = await lineIn(BUILDER, 'MaglevGraphBuilder::VisitGetNamedProperty()');
const VISIT_URL = `/${BUILDER}#L${VISIT_LINE}`;
const SPARKPLUG = 'v8/src/baseline/baseline-compiler.cc';
const SPARKPLUG_URL = `/${SPARKPLUG}#L${await lineIn(SPARKPLUG, 'BaselineCompiler::VisitGetNamedProperty()')}`;

test('clicking a definition opens its page, and back restores the line', async t => {
  const reader = await openReader(t, VISIT_URL);
  const { page } = reader;

  await reader.clickWord(VISIT_LINE, 'VisitGetNamedProperty');
  await reader.waitForPath('/symbol/');
  await page.waitForSelector('#page figure');
  assert.equal(await page.textContent('#page h1'), 'VisitGetNamedProperty');
  assert.equal(await page.locator('#page figure').count(), 6);

  await page.click('figure:has(figcaption b:text-is("Sparkplug")) a.source');
  await reader.waitForFile('v8/src/baseline/baseline-compiler.cc');
  assert.equal(await reader.location(), SPARKPLUG_URL);

  await page.goBack();
  await page.goBack();
  await reader.waitForFile('v8/src/maglev/maglev-graph-builder.cc');
  assert.equal(await reader.location(), VISIT_URL);
  assert.ok(await page.evaluate(line => scrollY > (line - 100) * LINE, VISIT_LINE));
});

test('hovering a name shows a card that stays while the pointer is on it', async t => {
  const reader = await openReader(t, '/v8/src/builtins/array-at.tq');
  const { page } = reader;
  const line = await reader.lineOf('ToObject_Inline');
  await reader.hoverUntil(line, 'ToObject_Inline', '#card:not([hidden])');
  const { x } = await reader.positionOf(line, 'ToObject_Inline');
  assert.match((await page.textContent('#card')) ?? '', /ToObject_Inline/);

  const card = (await page.locator('#card').boundingBox())!;
  await page.mouse.move(x, card.y + 20, { steps: 4 });
  await page.waitForTimeout(300);
  assert.ok(await page.isVisible('#card'));

  await page.mouse.move(1400, 850);
  await page.waitForSelector('#card', { state: 'hidden' });
});

test('clicking a use opens the definition and marks the name', async t => {
  const reader = await openReader(t, '/v8/src/builtins/array-at.tq');
  await reader.clickWord(await reader.lineOf('ToObject_Inline'), 'ToObject_Inline');
  await reader.waitForFile('v8/src/codegen/code-stub-assembler.cc');
  await reader.page.waitForSelector('.body u:not(.line)');
});

test('clicking an include opens the header', async t => {
  const reader = await openReader(t, '/v8/src/maglev/maglev-ir.cc');
  await reader.clickWord(await reader.lineOf('#include "src/maglev/maglev-ir.h"'), 'src/maglev');
  await reader.waitForFile('v8/src/maglev/maglev-ir.h');
});

test('a standard library include opens libc++', async t => {
  const reader = await openReader(t, '/v8/src/maglev/maglev-graph-builder.cc');
  await reader.clickWord(await reader.lineOf('#include <optional>'), 'optional');
  await reader.waitForFile('v8/third_party/libc++/src/include/optional');
});

const INCLUDES = [
  { from: 'v8/src/builtins/builtins-intl.cc', line: '#include "unicode/brkiter.h"', word: 'brkiter', to: 'v8/third_party/icu/source/common/unicode/brkiter.h' },
  { from: 'v8/src/base/platform/platform-posix.cc', line: '#include <pthread.h>', word: 'pthread', to: 'v8/build/linux/debian_bullseye_amd64-sysroot/usr/include/pthread.h' },
  { from: 'v8/src/builtins/builtins-definitions.h', line: '#include "torque-generated/builtin-definitions.h"', word: 'torque', to: 'v8/out/x64.index/gen/torque-generated/builtin-definitions.h' },
];

for (const { from, line, word, to } of INCLUDES) {
  test(`an include in ${from} opens the header the compiler reads`, async t => {
    const reader = await openReader(t, `/${from}`);
    const at = await reader.lineOf(line);
    await reader.goto(`/${from}#L${at}`);
    await reader.clickWord(at, word);
    await reader.waitForFile(to);
  });
}

test('companion files are listed and O cycles through them', async t => {
  const reader = await openReader(t, '/v8/src/maglev/maglev-ir.h');
  const { page } = reader;
  assert.deepEqual(await page.locator('#variants .seg > *').allTextContents(), ['.h', '-inl.h', '.cc']);
  await page.keyboard.press('o');
  await reader.waitForFile('v8/src/maglev/maglev-ir-inl.h');
});

test('architecture variants are listed', async t => {
  const { page } = await openReader(t, '/v8/src/compiler/backend/x64/code-generator-x64.cc');
  assert.ok((await page.locator('#arch option').count()) >= 8);
});

test('GitHub paths open the same file', async t => {
  const reader = await openReader(t, '/v8/v8/blob/main/src/objects/map.cc');
  assert.equal(await reader.location(), '/v8/src/objects/map.cc');
});

test('a guess in a file no build compiles is marked on the card', async t => {
  const path = 'v8/src/base/platform/platform-freebsd.cc';
  const reader = await openReader(t, `/${path}#L42`);
  await reader.hoverUntil(42, 'OS', '#card .why-uncompiled');
  assert.match((await reader.page.getAttribute('#card .why-uncompiled', 'title')) ?? '', /Nenhum dos builds/);
});
