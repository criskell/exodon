import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openReader } from './support/reader.ts';

test('a folder lists its files, with or without the trailing slash', async t => {
  for (const url of ['/v8/src/maglev/', '/v8/src/maglev']) {
    const { page } = await openReader(t, url);
    assert.equal(await page.textContent('#page h1'), 'maglev');
    assert.ok((await page.locator('.names li').count()) > 20);
  }
});

test('the bytecode page lists every bytecode', async t => {
  const { page } = await openReader(t, '/bytecodes');
  assert.ok((await page.locator('.names a').count()) > 150);
});

test('a plain symbol shows its definitions and uses', async t => {
  const { page } = await openReader(t, '/symbol/Scavenge');
  assert.ok((await page.locator('#page figure').count()) > 0);
  assert.ok((await page.locator('.hit').count()) > 0);
});

test('a missing file says so', async t => {
  const { page } = await openReader(t, '/v8/src/nope.cc');
  assert.match((await page.textContent('#page h1')) ?? '', /não encontrado/);
});

test('a folder opens with its essential files and can be sorted by name', async t => {
  const { page } = await openReader(t, '/v8/src/maglev/');
  const files = () => page.locator('#listing li > a:not(.dir) span').allTextContents();
  const inTree = () => page.evaluate(() => tree.items.filter(x => !x.dir && x.path.startsWith('v8/src/maglev/')).map(x => x.label));
  assert.equal(await page.textContent('#essentials b'), 'maglev-graph-builder.cc');
  await page.waitForFunction(() => tree.items.find(x => !x.dir && x.path.startsWith('v8/src/maglev/'))?.label === 'maglev-graph-builder');
  await page.waitForFunction(() => document.querySelectorAll('#listing li > a:not(.dir) span')[1]?.textContent === 'maglev-graph-builder');

  await page.click('#tools [data-order="name"]');
  const names = (await inTree()).filter(name => name.startsWith('maglev-'));
  assert.deepEqual(
    names.map(name => name.replace(/\..*/, '')),
    names.map(name => name.replace(/\..*/, '')).toSorted(),
  );
  assert.notEqual((await files())[1], 'maglev-graph-builder');

  await page.reload();
  await page.waitForSelector('#tools [data-order="name"][aria-pressed="true"]');
});

test('a slow server never holds the folder back, and the order settles later', async t => {
  const { page } = await openReader(t, '/bytecodes');
  const { promise: gate, resolve: release } = Promise.withResolvers<void>();
  await page.route(
    url => url.pathname === '/api/search',
    async route => {
      await gate;
      await route.continue();
    },
  );
  await page.evaluate(() => visit('/v8/src/maglev/'));
  await page.waitForSelector('#listing li');
  const after = (place: 'tree' | 'list') =>
    page.evaluate(place => {
      const names =
        place === 'tree'
          ? tree.items.filter(x => !x.dir && x.path.startsWith('v8/src/maglev/')).map(x => x.label)
          : [...document.querySelectorAll('#listing li > a:not(.dir) span')].slice(1).map(x => x.textContent);
      return names.indexOf('maglev-assembler') < names.indexOf('hamt.h');
    }, place);
  assert.equal(await after('tree'), false);
  release();
  await page.waitForFunction(() => weights.has('v8/src/maglev/maglev-ir.h'));
  assert.equal(await after('tree'), true);
  assert.equal(await after('list'), true);
});

test('every essential file exists in this revision', async t => {
  const { page } = await openReader(t, '/v8/src/maglev/');
  assert.deepEqual(await page.evaluate(() => [...essentials.keys()].filter(path => (path.startsWith('v8/') || app.set.has('linux/Makefile')) && !app.set.has(path))), []);
});
