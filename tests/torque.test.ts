import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SERVER, V8 } from './support/config.ts';

type Origin = [number, string, number];

const lineOf = (path: string, text: string) =>
  readFileSync(`${V8}/${path.replace(/^v8\//, '')}`, 'utf8')
    .split('\n')
    .findIndex(l => l.includes(text)) + 1;

async function generated(name: string): Promise<string | undefined> {
  const boot = (await (await fetch(`${SERVER}/api/boot`)).json()) as { name: string; files: string[] }[];
  return boot.flatMap(p => p.files.map(f => `${p.name}/${f}`)).find(p => p.endsWith(`/gen/torque-generated/${name}`));
}

async function originsOf(path: string): Promise<Origin[]> {
  const raw = new Uint8Array(await (await fetch(`${SERVER}/api/file?${new URLSearchParams({ path })}`)).arrayBuffer());
  const size = new DataView(raw.buffer).getUint32(0, true);
  return JSON.parse(new TextDecoder().decode(raw.subarray(8, 8 + size))).torque;
}

test('each part of a generated file names the Torque line it came from', async t => {
  const path = await generated('src/builtins/symbol-tq-csa.cc');
  if (!path) return t.skip('this clone has no Torque build');
  const origins = await originsOf(path);
  const at = (line: number) => origins.findLast(o => o[0] <= line);
  const macro = lineOf(path, 'TNode<Symbol> ThisSymbolValue_0(');
  assert.deepEqual(at(macro), [macro, 'v8/src/builtins/symbol.tq', lineOf('v8/src/builtins/symbol.tq', 'macro ThisSymbolValue(')]);
  const builtin = lineOf(path, 'TF_BUILTIN(SymbolPrototypeDescriptionGetter');
  assert.deepEqual(at(builtin)?.slice(1), ['v8/src/builtins/symbol.tq', lineOf('v8/src/builtins/symbol.tq', 'SymbolPrototypeDescriptionGetter(')]);
  assert.ok(origins.every(o => o[1].endsWith('.tq') && o[2] > 0));
});

test('a generated name clicked in V8 code knows its Torque origin', async t => {
  const path = 'v8/src/builtins/builtins-async-iterator-gen.cc';
  const line = lineOf(path, 'TorqueStructIteratorRecord sync_iterator_record');
  const source = readFileSync(`${V8}/${path.replace(/^v8\//, '')}`, 'utf8').split('\n');
  const col = source[line - 1].indexOf('TorqueStructIteratorRecord');
  const query = new URLSearchParams({ name: 'TorqueStructIteratorRecord', qual: '', path, line: String(line), col: String(col) });
  const [def] = (await (await fetch(`${SERVER}/api/def?${query}`)).json()) as { path: string; tq?: [string, number] }[];
  if (!def?.path.includes('/gen/torque-generated/')) return t.skip('this clone has no Torque build');
  assert.deepEqual(def.tq, ['v8/src/builtins/iterator.tq', lineOf('v8/src/builtins/iterator.tq', 'struct IteratorRecord {')]);
});

test('a type in a Torque class field goes to its own declaration, not where the language server points', async () => {
  const def = async (name: string, path: string, line: number) =>
    (await (await fetch(`${SERVER}/api/def?${new URLSearchParams({ name, path, line: String(line) })}`)).json()) as { path: string; line: number; exact: boolean }[];
  const heap = 'v8/src/objects/heap-object.tq',
    field = lineOf(heap, 'const map: Map;');
  const [map] = await def('Map', heap, field);
  assert.deepEqual([map.path, map.line, map.exact], ['v8/src/objects/map.tq', lineOf('v8/src/objects/map.tq', 'extern class Map extends HeapObject'), true]);
  const regexp = 'v8/src/builtins/regexp.tq';
  const [flag] = await def('kMultiline', regexp, lineOf(regexp, 'Flag::kMultiline'));
  assert.deepEqual([flag.path, flag.line], [regexp, lineOf(regexp, '  kMultiline,')]);
});
