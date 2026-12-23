import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { SERVER } from './support/config.ts';

interface Spot {
  path: string;
  line: number;
}

interface Run {
  sections: { kind: string; title: string; text: string }[];
  names: Record<string, Spot>;
  reasons: Record<string, Spot>;
  roles: Record<string, (Spot & { role: string })[]>;
  timeout: boolean;
}

const HOT = 'function add(a, b) { return a + b; } for (let i = 0; i < 2000000; i++) add(i, 1); print(add("a", 1));';

async function run(t: TestContext, code: string): Promise<Run | undefined> {
  const response = await fetch(`${SERVER}/api/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) });
  if (response.status === 404) {
    t.skip('this clone has no d8 build');
    return undefined;
  }
  return response.json();
}

test('a hot function goes through every tier and back', async t => {
  const result = await run(t, HOT);
  if (!result) return;
  const kinds = new Set(result.sections.filter(s => s.title === 'add').map(s => s.kind));
  for (const kind of ['bytecode', 'tier', 'maglev', 'code', 'deopt']) assert.ok(kinds.has(kind), kind);
  assert.equal(result.sections.at(-1)?.text.trim(), 'a1');
});

test('bytecodes, Maglev nodes and deopt reasons point into V8', async t => {
  const result = await run(t, HOT);
  if (!result) return;
  assert.equal(result.names.Ldar?.path, 'v8/src/interpreter/bytecodes.h');
  assert.equal(result.names.Int32AddWithOverflow?.path, 'v8/src/maglev/maglev-ir.h');
  assert.equal(result.reasons['not a Smi']?.path, 'v8/src/deoptimizer/deoptimize-reason.h');
});

test('what a script prints is kept apart from its bytecode', async t => {
  const result = await run(t, 'print("hr/")');
  if (!result) return;
  assert.deepEqual(
    result.sections.map(s => s.kind),
    ['bytecode', 'output'],
  );
  assert.equal(result.sections[1]?.text.trim(), 'hr/');
  assert.ok(!result.sections[0]?.text.trimEnd().endsWith('\nhr/'));
});

test('each bytecode leads to the code that runs it in every tier, and each node to its codegen', async t => {
  const result = await run(t, HOT);
  if (!result) return;
  const roles = (name: string) => Object.fromEntries((result.roles[name] ?? []).map(r => [r.role, r.path]));
  assert.deepEqual(roles('Add'), {
    ignition: 'v8/src/interpreter/interpreter-generator.cc',
    maglev: 'v8/src/maglev/maglev-graph-builder.cc',
    turbofan: 'v8/src/compiler/bytecode-graph-builder.cc',
  });
  assert.deepEqual(roles('Int32AddWithOverflow'), { codegen: 'v8/src/maglev/x64/maglev-ir-x64.cc' });
});

test('a script that never ends is stopped', async t => {
  const result = await run(t, 'while (true) {}');
  if (!result) return;
  assert.equal(result.timeout, true);
});

test('only JSON requests run code', async () => {
  const response = await fetch(`${SERVER}/api/run`, { method: 'POST', body: 'code=1' });
  assert.equal(response.status, 415);
});
