import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after } from 'node:test';
import { chromium } from 'playwright-core';
import { DESKTOP, LAUNCH, SERVER, V8 } from './config.js';

const browser = await chromium.launch(LAUNCH);
after(() => browser.close());

export const readSource = path => readFile(join(V8, path), 'utf8');

export async function lineIn(path, text) {
  const source = await readSource(path);
  const at = source.indexOf(text);
  assert.ok(at >= 0, `${path} has no "${text}"`);
  return source.slice(0, at).split('\n').length;
}

export async function openReader(t, url, viewport = DESKTOP) {
  const context = await browser.newContext({
    viewport,
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const page = await context.newPage();
  const errors = [];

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
  constructor(page) {
    this.page = page;
  }

  async goto(url) {
    await this.page.goto(SERVER + url);
    await this.page.waitForFunction(() => app.set.size > 0 && (view.file || !$('page').hidden));
  }

  location() {
    return this.page.evaluate(() => location.pathname + location.hash);
  }

  waitForFile(path) {
    return this.page.waitForFunction(
      path => location.pathname === '/' + path && view.file?.path === path,
      path,
    );
  }

  waitForPath(prefix) {
    return this.page.waitForFunction(prefix => location.pathname.startsWith(prefix), prefix);
  }

  waitForText(selector, text) {
    return this.page.waitForFunction(
      ([selector, text]) => document.querySelector(selector)?.textContent.toLowerCase().includes(text.toLowerCase()),
      [selector, text],
    );
  }

  lineOf(text) {
    return this.page.evaluate(text => lineAt(view.file, view.file.text.indexOf(text)), text);
  }

  positionOf(line, word) {
    return this.page.evaluate(([line, word]) => {
      const box = code.getBoundingClientRect();
      const column = lineText(view.file, line).indexOf(word) + 1.5;
      return {
        x: box.left + view.gutter + column * view.char - code.scrollLeft,
        y: box.top + (line - 0.5) * LINE,
      };
    }, [line, word]);
  }

  definitionOf(path, line, name) {
    return this.page.evaluate(query => getJSON('def', query), { path, line, name });
  }

  textOf(line) {
    return this.page.evaluate(line => lineText(view.file, line), line);
  }

  async currentLine() {
    return this.textOf(await this.page.evaluate(() => Number(location.hash.slice(2))));
  }

  async clickWord(line, word) {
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

  hasTreeItem(path) {
    return this.page.evaluate(path => tree.items.some(item => item.path === path || item.files?.some(file => file[1] === path)), path);
  }

  isFolderOpen(path) {
    return this.page.evaluate(path => opened.has(path), path);
  }

  selectedTreePath() {
    return this.page.evaluate(() => tree.items[tree.active]?.path);
  }

  scrollTreeTo(path) {
    return this.page.evaluate(path => {
      const index = tree.items.findIndex(item => item.path === path);
      tree.host.scrollTo(0, (index - 6) * ROW);
    }, path);
  }
}
