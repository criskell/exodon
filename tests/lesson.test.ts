import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openReader } from './support/reader.ts';

const LESSONS = [
  { title: 'a keyword explains itself', file: 'v8/src/objects/map.h', from: 'namespace v8', word: 'namespace', lesson: 'namespace' },
  { title: 'a lambda explains its capture', file: 'v8/src/compiler/js-call-reducer.cc', from: 'auto emit_at = [&]', word: '[&]', lesson: 'lambda' },
  { title: 'std::move explains itself', file: 'v8/src/compiler/js-call-reducer.cc', from: 'std::move(', word: 'move', lesson: 'std::move' },
  { title: 'a Torque keyword explains itself', file: 'v8/src/builtins/symbol.tq', from: 'transitioning macro ThisSymbolValue', word: 'transitioning', lesson: 'transitioning' },
  { title: 'js-implicit explains itself as one word', file: 'v8/src/builtins/symbol.tq', from: 'js-implicit context', word: 'implicit', lesson: 'js-implicit' },
  { title: 'a Torque label explains itself', file: 'v8/src/builtins/array-at.tq', from: 'otherwise', word: 'otherwise', lesson: 'labels' },
];

for (const { title, file, from, word, lesson } of LESSONS) {
  test(title, async t => {
    const reader = await openReader(t, `/${file}`);
    const line = await reader.lineOf(from);
    await reader.goto(`/${file}#L${line}`);
    await reader.hoverUntil(line, word, '#card.teaching:not([hidden]) .lesson-head code');
    assert.match((await reader.page.textContent('.lesson-head code')) ?? '', new RegExp(lesson.replace(/[[\]&]/g, '\\$&')));
  });
}

test('a comment teaches nothing', async t => {
  const reader = await openReader(t, '/v8/src/objects/map.h');
  const line = await reader.lineOf('// ');
  const { x, y } = await reader.positionOf(line, '//');
  await reader.page.mouse.move(x + 30, y);
  await reader.page.waitForTimeout(600);
  assert.ok(!(await reader.page.isVisible('#card.teaching')));
});
