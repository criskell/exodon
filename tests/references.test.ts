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
  const refs = await referencesOf('src/maglev/maglev-graph-builder.h', 'BuildContinuationForPolymorphicPropertyLoad(', 'BuildContinuationForPolymorphicPropertyLoad');
  if (!refs) return t.skip('this clone has no exact index');
  assert.equal(refs.def?.path, 'src/maglev/maglev-graph-builder.cc');
  assert.ok(refs.uses.some(u => u.within === 'TryBuildPolymorphicPropertyAccess' && u.text.includes('BuildContinuationForPolymorphicPropertyLoad(')));
});

test('a virtual method lists the classes that override it', async t => {
  const refs = await referencesOf('src/objects/visitors.h', 'virtual void VisitPointers(', 'VisitPointers');
  if (!refs) return t.skip('this clone has no exact index');
  assert.ok(refs.overrides.length > 10);
  assert.ok(refs.overrides.every(o => o.path !== 'src/objects/visitors.h' || o.line !== refs.def?.line));
});

test('a name the index does not know returns nothing', async () => {
  const query = new URLSearchParams({ path: 'src/objects/visitors.h', line: '1', name: 'zzqq' });
  assert.equal(await (await fetch(`${SERVER}/api/refs?${query}`)).json(), null);
});
