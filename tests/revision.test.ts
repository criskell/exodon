import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SERVER } from './support/config.ts';
import { openReader } from './support/reader.ts';

const PATH = 'v8/src/maglev/maglev-ir.h';

interface Change {
  hash: string;
  summary: string;
}

const olderChange = async () => {
  const changes: Change[] = await (await fetch(`${SERVER}/api/log?${new URLSearchParams({ path: PATH, skip: '0' })}`)).json();
  assert.ok(changes.length > 5);
  return changes[5];
};

const address = () => location.pathname + location.search + location.hash;

const fileText = () => (globalThis as unknown as { view: { file: { text: string; rev?: string } } }).view.file;

test('a file opens as it was in an older commit and leads back to the current one', async t => {
  const change = await olderChange();
  const reader = await openReader(t, `/${PATH}?rev=${change.hash}#L40`);
  const { page } = reader;
  page.setDefaultTimeout(15000);
  await page.waitForSelector('#rev-bar:not([hidden])');
  const bar = (await page.textContent('#rev-bar')) ?? '';
  assert.match(bar, new RegExp(change.hash.slice(0, 11)));
  await page.waitForFunction(summary => document.querySelector('#rev-bar .rev-sum')?.textContent?.includes(summary), change.summary);
  assert.match(bar, /links seguem o código atual/);
  assert.equal(await page.isVisible('#history'), false);
  const old = await page.evaluate(fileText);
  assert.equal(old.rev, change.hash);

  const { x, y } = await page.evaluate(() => {
    const { code, LINE } = globalThis as unknown as { code: HTMLElement; LINE: number };
    const r = code.getBoundingClientRect();
    return { x: r.left + 20, y: r.top + 44.5 * LINE };
  });
  await page.mouse.click(x, y);
  await page.waitForFunction(() => location.hash === '#L45');
  assert.equal(await page.evaluate(address), `/${PATH}?rev=${change.hash}#L45`);

  assert.equal(await page.getAttribute('#rev-bar .rev-now', 'href'), `/${PATH}`);
  await page.click('#rev-bar .rev-now');
  await page.waitForFunction(() => !(globalThis as unknown as { view: { file: { rev?: string } } }).view.file.rev);
  assert.equal(await page.evaluate(address), `/${PATH}#L45`);
  assert.ok(await page.isHidden('#rev-bar'));
  const now = await page.evaluate(fileText);
  assert.notEqual(now.text, old.text);
});

test('the commits panel opens the file at a commit, and an unknown commit says so', async t => {
  const reader = await openReader(t, `/${PATH}`);
  const { page } = reader;
  page.setDefaultTimeout(15000);
  await page.click('#log-open');
  await page.locator('.log-row').nth(1).click();
  const href = (await page.getAttribute('.log-open', 'href')) ?? '';
  assert.match(href, new RegExp(`^/${PATH}\\?rev=[0-9a-f]{40}$`));
  await page.click('.log-open');
  await page.waitForSelector('#rev-bar:not([hidden])');
  assert.equal(await page.evaluate(address), href);

  await reader.goto(`/${PATH}?rev=0123456789abcdef`);
  await reader.waitForText('#page h1', 'Arquivo não encontrado');
});

test('the permalink pins the current revision', async t => {
  const reader = await openReader(t, `/${PATH}#L12`);
  const { page } = reader;
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.click('#permalink');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(link, new RegExp(`/${PATH}\\?rev=[0-9a-f]{40}#L12$`));
});
