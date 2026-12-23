import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lineIn, openReader } from './support/reader.ts';

const HEAP = '/v8/src/heap/heap.cc';
const BUILDER = 'v8/src/maglev/maglev-graph-builder.cc';
const SPARKPLUG = 'v8/src/baseline/baseline-compiler.cc';
const SPARKPLUG_URL = `/${SPARKPLUG}#L${await lineIn(SPARKPLUG, 'BaselineCompiler::VisitGetNamedProperty()')}`;

const folderRow = (name: string) => `#tree .row.dir:has(span:text-is("${name}"))`;

test('the tree reveals the open file', async t => {
  const reader = await openReader(t, HEAP);
  assert.equal(await reader.page.textContent('#tree .on a'), 'heap.cc');
  assert.ok(await reader.isFolderOpen('v8/src/heap'));
  assert.ok(!(await reader.isFolderOpen('v8/src/maglev')));
  for (const name of ['heap-inl.h', 'heap.cc', 'heap.h']) {
    assert.ok(await reader.hasTreeItem(`v8/src/heap/${name}`), name);
  }

  await reader.page.evaluate(() => go('v8/src/objects/map.cc'));
  await reader.waitForFile('v8/src/objects/map.cc');
  assert.equal(await reader.selectedTreePath(), 'v8/src/objects/map.cc');
});

test('src comes first and the other folders are there', async t => {
  const reader = await openReader(t, HEAP);
  assert.equal(await reader.page.evaluate(() => tree.items[1].path), 'v8/src');
  assert.ok(await reader.hasTreeItem('v8/test'));
});

test('clicking a file opens it', async t => {
  const reader = await openReader(t, HEAP);
  await reader.page.click('#tree .on small a:text-is(".h")');
  await reader.waitForFile('v8/src/heap/heap.h');
  assert.equal(await reader.page.textContent('#tree .on a'), 'heap.h');
});

test('parent folders stay pinned while scrolling', async t => {
  const { page } = await openReader(t, HEAP);
  await page.evaluate(() => {
    tree.host.scrollTop = (tree.active + 5) * ROW;
  });
  await page.waitForSelector('#trunk .row >> nth=1');
  assert.deepEqual(await page.locator('#trunk .row span').allTextContents(), ['v8', 'src', 'heap']);
});

async function pressOnFolder(reader: Awaited<ReturnType<typeof openReader>>, key: string, done: () => Promise<void>) {
  const { page } = reader;
  for (let tries = 0; tries < 5; tries++) {
    await page.waitForFunction(() => {
      if (tree.items[tree.active]?.path !== 'v8/src/heap') tree.activate(tree.items.findIndex(item => item.path === 'v8/src/heap'));
      if (!document.activeElement?.closest('#tree')) document.getElementById('tree')?.focus();
      return Boolean(document.activeElement?.closest('#tree')) && tree.items[tree.active]?.path === 'v8/src/heap';
    });
    await page.keyboard.press(key);
    if (
      await done().then(
        () => true,
        () => false,
      )
    )
      return;
  }
  await done();
}

test('folders open and close with the mouse and the arrow keys', async t => {
  const reader = await openReader(t, HEAP);
  const { page } = reader;

  await reader.waitForTreeItem('v8/src/heap/heap.cc');
  await pressOnFolder(reader, 'ArrowLeft', () => reader.waitForFolder('v8/src/heap', false));
  await pressOnFolder(reader, 'ArrowRight', () => reader.waitForTreeItem('v8/src/heap/heap.cc'));

  await reader.scrollTreeTo('v8/src');
  await page
    .locator(`${folderRow('src')} .chevron`)
    .first()
    .click();
  await reader.waitForTreeItem('v8/src/heap', false);
});

test('architecture folders sit beside the others and open with their files', async t => {
  const reader = await openReader(t, '/v8/src/maglev/maglev-ir.h');
  assert.ok(await reader.hasTreeItem('v8/src/maglev/arm64'));
  assert.ok(!(await reader.isFolderOpen('v8/src/maglev/arm64')));

  await reader.goto('/v8/src/maglev/arm64/maglev-ir-arm64.cc');
  assert.ok(await reader.isFolderOpen('v8/src/maglev/arm64'));
  assert.equal(await reader.selectedTreePath(), 'v8/src/maglev/arm64/maglev-ir-arm64.cc');
});

test('the bytecode being read is marked in every tier', async t => {
  const reader = await openReader(t, SPARKPLUG_URL);
  const { page } = reader;
  await page.waitForSelector('#tracked:not([hidden])');
  assert.equal(await page.textContent('#tracked'), 'GetNamedProperty');

  const marked = await page.evaluate(() => app.marks.map(mark => mark.path.split('/')[2]));
  for (const folder of ['interpreter', 'baseline', 'maglev', 'compiler']) {
    assert.ok(marked.includes(folder), folder);
  }

  await reader.scrollTreeTo('v8/src/maglev');
  await page.click(`${folderRow('maglev')} .mark`);
  await reader.waitForFile('v8/src/maglev/maglev-graph-builder.cc');
  assert.equal(await reader.location(), `/${BUILDER}#L${await lineIn(BUILDER, 'MaglevGraphBuilder::VisitGetNamedProperty()')}`);

  await page.click('#tracked a');
  await reader.waitForPath('/symbol/GetNamedProperty');
});

test('a hidden sidebar stays hidden after reloading', async t => {
  const reader = await openReader(t, HEAP);
  await reader.page.keyboard.press('Control+b');
  assert.ok(!(await reader.page.isVisible('#side')));
  await reader.goto(HEAP);
  assert.ok(!(await reader.page.isVisible('#side')));
});
