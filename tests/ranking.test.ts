import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Def } from '../web/src/types.ts';
import { SERVER } from './support/config.ts';

const FIRST = {
  'a class beats its uses': ['scavenger', 'Scavenger'],
  'words may come apart': ['visit get named', 'VisitGetNamedProperty'],
  'a word may name the folder': ['maglev checkmaps', 'CheckMaps'],
  'a word may name the class': ['heap allocate raw', 'AllocateRaw'],
  'underscores are not needed': ['load ic miss', 'Runtime_LoadIC_Miss'],
  'initials find the class': ['MGB', 'MaglevGraphBuilder'],
  'a typo is forgiven': ['chekcmaps', 'CheckMaps'],
  'a V8 concept opens its class': ['hidden class', 'Map'],
};

const find = async (query: string): Promise<Def[]> => (await fetch(`${SERVER}/api/symbols?q=${encodeURIComponent(query)}`)).json();

for (const [title, [query, name]] of Object.entries(FIRST)) {
  test(title, async () => {
    const [first] = await find(query);
    assert.equal(first?.name, name);
  });
}

test('the main class comes before its RegExp namesake', async () => {
  const [first] = await find('BytecodeGenerator');
  assert.equal(first.path, 'v8/src/interpreter/bytecode-generator.h');
});

test('a query that matches nothing returns nothing', async () => {
  assert.deepEqual(await find('zzqqxxyyww'), []);
});
