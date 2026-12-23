import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, type TestContext } from 'node:test';
import { chromium, type Page } from 'playwright-core';
import type {} from '../../web/src/debug.ts';
import type { Def } from '../../web/src/types.ts';
import { DESKTOP, LAUNCH, SERVER, V8 } from './config.ts';

const browser = await chromium.launch(LAUNCH);
after(() => browser.close());

export const readSource = (path: string) => readFile(join(V8, path.replace(/^v8\//, '')), 'utf8');

export async function lineIn(path: string, text: string) {
  const source = await readSource(path);
  const at = source.indexOf(text);
  assert.ok(at >= 0, `${path} has no "${text}"`);
  return source.slice(0, at).split('\n').length;
}

export async function openReader(t: TestContext, url: string, viewport = DESKTOP) {
  const context = await browser.newContext({
    viewport,
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const page = await context.newPage();
  const errors: string[] = [];

  page.setDefaultTimeout(5000);
  page.on('pageerror', error => errors.push(error.message));
  t.after(async () => {
    await context.close();
    assert.deepEqual(errors, [], 'the page threw errors');
  });

  const reader = new Reader(page);
  await reader.goto(url);
  return reader;
}

class Reader {
  page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  async goto(url: string) {
    await this.page.goto(SERVER + url);
    await this.page.waitForFunction(() => app.set.size > 0 && (view.file || !$('page').hidden));
  }

  location() {
    return this.page.evaluate(() => location.pathname + location.hash);
  }

  waitForFile(path: string) {
    return this.page.waitForFunction(path => decodeURIComponent(location.pathname) === `/${path}` && view.file?.path === path, path);
  }

  waitForPath(prefix: string) {
    return this.page.waitForFunction(prefix => location.pathname.startsWith(prefix), prefix);
  }

  waitForText(selector: string, text: string) {
    return this.page.waitForFunction(([selector, text]) => document.querySelector(selector)?.textContent?.toLowerCase().includes(text.toLowerCase()), [selector, text]);
  }

  lineOf(text: string) {
    return this.page.evaluate(text => lineAt(view.file!, view.file!.text.indexOf(text)), text);
  }

  positionOf(line: number, word: string) {
    return this.page.evaluate(
      ({ line, word }) => {
        const box = code.getBoundingClientRect();
        const column = lineText(view.file!, line).indexOf(word) + 1.5;
        return {
          x: box.left + view.gutter + column * view.char - code.scrollLeft,
          y: box.top + (line - 0.5) * LINE,
        };
      },
      { line, word },
    );
  }

  definitionOf(path: string, line: number, name: string, qual = '') {
    return this.page.evaluate(query => getJSON<Def[]>('def', query), { path, line, name, qual });
  }

  textOf(line: number) {
    return this.page.evaluate(line => lineText(view.file!, line), line);
  }

  async currentLine() {
    return this.textOf(await this.page.evaluate(() => Number(location.hash.slice(2))));
  }

  async clickWord(line: number, word: string) {
    const { x, y } = await this.positionOf(line, word);
    await this.page.mouse.click(x, y);
  }

  async copySelection() {
    await this.page.keyboard.press('Control+c');
    return this.page.evaluate(() => navigator.clipboard.readText());
  }

  fitsViewport() {
    return this.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  }

  hasTreeItem(path: string) {
    return this.page.evaluate(path => tree.items.some(item => item.path === path || item.files?.some(file => file[1] === path)), path);
  }

  async hoverUntil(line: number, word: string, selector: string) {
    const shown = this.page.locator(selector);
    for (let tries = 0; tries < 10 && !(await shown.isVisible()); tries++) {
      const { x, y } = await this.positionOf(line, word);
      await this.page.mouse.move(0, 0);
      await this.page.mouse.move(x, y, { steps: 2 });
      await shown.waitFor({ timeout: 1500 }).catch(() => {});
    }
    await shown.waitFor();
  }

  async waitForTreeItem(path: string, shown = true) {
    await this.page.waitForFunction(({ path, shown }) => tree.items.some(item => item.path === path || item.files?.some(file => file[1] === path)) === shown, { path, shown });
  }

  async waitForFolder(path: string, open: boolean) {
    await this.page.waitForFunction(({ path, open }) => opened.has(path) === open, { path, open });
  }

  isFolderOpen(path: string) {
    return this.page.evaluate(path => opened.has(path), path);
  }

  selectedTreePath() {
    return this.page.evaluate(() => tree.items[tree.active]?.path);
  }

  scrollTreeTo(path: string) {
    return this.page.evaluate(path => {
      const index = tree.items.findIndex(item => item.path === path);
      tree.host.scrollTo(0, (index - 6) * ROW);
    }, path);
  }
}
