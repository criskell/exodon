import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { SERVER } from './support/config.ts';
import { lineIn } from './support/reader.ts';

interface Fun {
  name: string;
  scope: string;
  path: string;
  line: number;
  callers: number;
}

interface Edge {
  fun: Fun;
  how: 'direct' | 'template' | 'virtual' | 'value';
  count: number;
  sites: { path: string; line: number; col: number; text: string }[];
}

interface Calls {
  root: Fun;
  callers: Edge[];
  callees: Edge[];
}

async function calls(t: TestContext, path: string, text: string, name: string): Promise<Calls | undefined> {
  const line = await lineIn(path, text);
  const response = await fetch(`${SERVER}/api/calls?${new URLSearchParams({ path, line: String(line), name, qual: '' })}`);
  if (response.status === 404) {
    t.skip('this clone has no exact index');
    return undefined;
  }
  return response.json();
}

test('callers are grouped by the function that calls, with each call site', async t => {
  const result = await calls(t, 'v8/src/objects/map-inl.h', 'Map::GetBackPointer(', 'GetBackPointer');
  if (!result) return;
  assert.equal(result.root.name, 'GetBackPointer');
  const verify = result.callers.find(e => e.fun.name === 'MapVerify');
  assert.ok(verify && verify.count > 1 && verify.sites.every(s => s.text.includes('GetBackPointer')));
  assert.equal(
    result.root.callers,
    result.callers.filter(e => e.how !== 'value').reduce((n, e) => n + e.count, 0),
  );
  assert.ok(result.callers.every(e => !e.fun.scope.includes('__anon')));
});

test('a call made inside a template counts as a caller', async t => {
  const result = await calls(t, 'v8/src/maglev/maglev-graph-printer.cc', 'MaglevPrintingVisitor::PreProcessBasicBlock(', 'PreProcessBasicBlock');
  if (!result) return;
  const template = result.callers.find(e => e.how === 'template');
  if (!template) return t.skip('this clone has no template instances');
  assert.equal(template.fun.path, 'v8/src/maglev/maglev-graph-processor.h');
});

test('a call through the base class shows up as virtual', async t => {
  const result = await calls(t, 'v8/src/compiler/js-call-reducer.cc', 'Reduction JSCallReducer::Reduce(', 'Reduce');
  if (!result) return;
  const base = result.callers.find(e => e.how === 'virtual');
  assert.equal(base?.fun.scope, 'v8::internal::compiler::Reducer');
});

test('callees come in the order the body calls them', async t => {
  const result = await calls(t, 'v8/src/compiler/js-call-reducer.cc', 'Reduction JSCallReducer::Reduce(', 'Reduce');
  if (!result) return;
  const names = result.callees.map(e => e.fun.name);
  assert.ok(names.indexOf('ReduceJSConstruct') < names.indexOf('ReduceJSCall'));
  assert.ok(names.indexOf('ReduceJSCall') >= 0);
  const call = result.callees.find(e => e.fun.name === 'ReduceJSCall');
  assert.ok(call && call.fun.callers > 0);
});
