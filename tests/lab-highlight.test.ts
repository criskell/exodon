import assert from 'node:assert/strict';
import { test } from 'node:test';
import { highlight } from '../web/src/lab/js.ts';

test('lab code is coloured like the reader', () => {
  assert.equal(
    highlight('function add(a, b) { return a + "x"; } // ok'),
    '<i class="t1">function</i> <i class="t7">add</i>(a, b) { <i class="t1">return</i> a + <i class="t2">&quot;x&quot;</i>; } <i class="t3">// ok</i>',
  );
  assert.equal(
    highlight('for (let i = 0; i < 2e6; i++) print(i)'),
    '<i class="t1">for</i> (<i class="t1">let</i> i = <i class="t4">0</i>; i &lt; <i class="t4">2e6</i>; i++) <i class="t7">print</i>(i)',
  );
});
