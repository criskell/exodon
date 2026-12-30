import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lineIn, openReader, readSource } from './support/reader.ts';

const BUILDER = 'v8/src/maglev/maglev-graph-builder.cc';
const VISIT = 'MaglevGraphBuilder::VisitGetNamedProperty()';
const LINE_OF_VISIT = await lineIn(BUILDER, VISIT);
const arrow = (line: number) => `.gut [data-fold="${line}"]`;

async function openVisit(t: Parameters<typeof openReader>[0]) {
  const reader = await openReader(t, `/${BUILDER}#L${LINE_OF_VISIT}`);
  const fold = await reader.page.evaluate(line => view.file!.folds!.get(line)!, LINE_OF_VISIT);
  return { reader, page: reader.page, fold };
}

test('the gutter arrow folds a function and the line count opens it again', async t => {
  const { reader, page, fold } = await openVisit(t);
  const before = await page.locator('#canvas .gut').allTextContents();
  await page.click(arrow(LINE_OF_VISIT));
  const row = await page.evaluate(line => rowOf(view.file!, line), fold.from - 1);
  assert.equal(await page.evaluate(line => rowOf(view.file!, line), fold.end + 1), row + 1);
  const numbers = (await page.locator('#canvas .gut').allTextContents()).join('').split('\n');
  assert.equal(numbers[numbers.indexOf(String(fold.from - 1)) + 1], String(fold.end + 1));
  assert.equal(await reader.location(), `/${BUILDER}#L${LINE_OF_VISIT}`);

  await page.click('.body .rest');
  assert.deepEqual(await page.locator('#canvas .gut').allTextContents(), before);
});

test('F folds the function being read, and a reload keeps it folded', async t => {
  const { page } = await openVisit(t);
  await page.keyboard.press('f');
  await page.waitForSelector(`${arrow(LINE_OF_VISIT)}[aria-expanded="false"]`);
  await page.reload();
  await page.waitForSelector(`${arrow(LINE_OF_VISIT)}[aria-expanded="false"]`);
  await page.keyboard.press('f');
  await page.waitForSelector(`${arrow(LINE_OF_VISIT)}[aria-expanded="true"]`);
});

test('everything folds and unfolds at once, and going to a hidden line opens it', async t => {
  const { page, fold } = await openVisit(t);
  await page.click('#fold-all');
  assert.equal(await page.getAttribute('#fold-all', 'aria-pressed'), 'true');
  await page.evaluate(([path, line]) => go(path as string, line as number), [BUILDER, fold.from] as const);
  await page.waitForFunction(line => rowOf(view.file!, line) === rowOf(view.file!, line - 1) + 1, fold.from);
  const top = await page.evaluate(line => code.getBoundingClientRect().top + rowOf(view.file!, line) * LINE, fold.from);
  assert.ok(top > 80 && top < 800, `line is at ${top}px`);

  assert.equal(await page.getAttribute('#fold-all', 'aria-pressed'), 'false');
  await page.keyboard.press('Shift+F');
  await page.keyboard.press('Shift+F');
  assert.equal(await page.evaluate(() => view.file!.gaps!.length), 0);
});

test('names below a fold are still found under the mouse, and copying keeps the folded text', async t => {
  const { reader, page, fold } = await openVisit(t);
  await page.click(arrow(LINE_OF_VISIT));
  const next = await page.evaluate(from => {
    const file = view.file!;
    for (let n = from; ; n++) if (/[A-Za-z]{4}/.test(lineText(file, n))) return n;
  }, fold.end + 1);
  const points = await page.evaluate(
    ([first, next]) => {
      const box = code.getBoundingClientRect();
      const at = (line: number) => box.top + (rowOf(view.file!, line) + 0.5) * LINE;
      return { x: box.left + view.gutter + 1, from: at(first), to: at(next) };
    },
    [LINE_OF_VISIT, next] as const,
  );
  await page.mouse.move(points.x, points.from);
  await page.mouse.down();
  await page.mouse.move(points.x + 40, points.from + 10, { steps: 3 });
  await page.mouse.move(points.x, points.to, { steps: 3 });
  await page.mouse.up();
  const source = (await readSource(BUILDER)).split('\n');
  assert.equal(await reader.copySelection(), `${source.slice(LINE_OF_VISIT - 1, next - 1).join('\n')}\n`);
});

test('the opening brace is found after constructor initializers', async t => {
  const { page } = await openVisit(t);
  const wrong = await page.evaluate(() => {
    const file = view.file!;
    return [...file.folds!.values()]
      .filter(f => f.kind === 'body' && !/\{\s*(\/\/.*)?\\?$/.test(lineText(file, f.from - 1)) && !/^\s*\{/.test(lineText(file, f.from)))
      .map(f => `${f.line}: ${lineText(file, f.from - 1)}`);
  });
  assert.deepEqual(wrong, []);
});

const partsOf = (page: Awaited<ReturnType<typeof openVisit>>['page']) =>
  page.evaluate(() => {
    const file = view.file!;
    return [...file.folds!.values()]
      .filter(f => f.kind === 'part')
      .map(f => ({ head: lineText(file, f.line), last: lineText(file, f.end), next: lineText(file, f.end + 1), size: f.end - f.from + 1 }));
  });

test('blocks, conditional branches and long comments fold on their own', async t => {
  const { page } = await openReader(t, '/v8/src/base/platform/time.cc');
  const parts = await partsOf(page);
  assert.ok(parts.some(p => /^\s*if \(.*\{$/.test(p.head) && /^\s*\}$/.test(p.last)));
  assert.ok(parts.some(p => p.head.startsWith('// ')));
  const branches = parts.filter(p => /^#\s*(if|el)/.test(p.head));
  assert.ok(branches.length > 10);
  assert.deepEqual(
    branches.filter(p => !/^#\s*(el|endif)/.test(p.next)),
    [],
  );
  const elses = parts.filter(p => /^\s*\} else/.test(p.next));
  assert.ok(elses.length > 0);
});

test('an #if branch folds from the gutter and keeps its #else', async t => {
  const { page } = await openReader(t, '/v8/src/base/platform/time.cc');
  const fold = await page.evaluate(() => [...view.file!.folds!.values()].find(f => lineText(view.file!, f.line).startsWith('#if') && lineText(view.file!, f.end + 1).startsWith('#el'))!);
  await page.evaluate(([path, line]) => go(path as string, line as number), ['v8/src/base/platform/time.cc', fold.line] as const);
  await page.click(arrow(fold.line));
  assert.equal(await page.evaluate(f => rowOf(view.file!, f.end + 1) - rowOf(view.file!, f.line), fold), 1);
});

test('F folds the innermost block around the marked line', async t => {
  const { page } = await openReader(t, `/${BUILDER}`);
  const fold = await page.evaluate(() => [...view.file!.folds!.values()].find(f => f.kind === 'part' && /^\s+if \(/.test(lineText(view.file!, f.line)))!);
  await page.evaluate(([path, line]) => go(path as string, line as number), [BUILDER, fold.from] as const);
  await page.keyboard.press('f');
  await page.waitForSelector(`${arrow(fold.line)}[aria-expanded="false"]`);
});
