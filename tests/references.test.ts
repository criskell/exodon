import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SERVER } from './support/config.ts';
import { lineIn } from './support/reader.ts';

interface Use {
  path: string;
  line: number;
  within: string;
  text: string;
}

interface Refs {
  def: Use | null;
  total: number;
  uses: Use[];
  overrides: Use[];
}

async function referencesOf(path: string, text: string, name: string): Promise<Refs | null> {
  const line = await lineIn(path, text);
  const query = new URLSearchParams({ path, line: String(line), name });
  return (await fetch(`${SERVER}/api/refs?${query}`)).json();
}

test('a method lists its callers with the function that calls it', async t => {
  const refs = await referencesOf('v8/src/maglev/maglev-graph-builder.h', 'BuildContinuationForPolymorphicPropertyLoad(', 'BuildContinuationForPolymorphicPropertyLoad');
  if (!refs) return t.skip('this clone has no exact index');
  assert.equal(refs.def?.path, 'v8/src/maglev/maglev-graph-builder.cc');
  assert.ok(refs.uses.some(u => u.within === 'TryBuildPolymorphicPropertyAccess' && u.text.includes('BuildContinuationForPolymorphicPropertyLoad(')));
});

test('a virtual method lists the classes that override it', async t => {
  const refs = await referencesOf('v8/src/objects/visitors.h', 'virtual void VisitPointers(', 'VisitPointers');
  if (!refs) return t.skip('this clone has no exact index');
  assert.ok(refs.overrides.length > 10);
  assert.ok(refs.overrides.every(o => o.path !== 'v8/src/objects/visitors.h' || o.line !== refs.def?.line));
});

test('a name the index does not know returns nothing', async () => {
  const query = new URLSearchParams({ path: 'v8/src/objects/visitors.h', line: '1', name: 'zzqq' });
  assert.equal(await (await fetch(`${SERVER}/api/refs?${query}`)).json(), null);
});

interface Class {
  name: string;
  path: string;
}

interface Family {
  class: Class;
  bases: Class[];
  derived: { depth: number; class: Class }[];
  more: number;
}

const familyOf = async (name: string): Promise<Family> => (await fetch(`${SERVER}/api/family?${new URLSearchParams({ name, path: 'v8/src/objects/map.h', line: '1' })}`)).json();

test('a class shows the chain of classes above it, Torque bases included', async () => {
  const family = await familyOf('JSObject');
  assert.equal(family.class.path, 'v8/src/objects/js-objects.h');
  assert.deepEqual(family.bases.map(b => b.name).slice(0, 2), ['JSReceiver', 'HeapObject']);
});

test('a class shows every class below it, at its depth', async () => {
  const { derived } = await familyOf('JSObject');
  const array = derived.find(d => d.class.name === 'JSArray');
  assert.equal(array?.depth, 1);
  assert.ok(derived.some(d => d.depth > 1));
});
