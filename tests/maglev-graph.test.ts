import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseGraph } from '../web/src/lab/maglev.ts';

const DUMP = `----- Register allocation -----
Graph

    1/5: HeapConstant(0x083701004969 <NativeContext[313]>) → v-1, live range: [1-12]
 Block b0
   0 : 0b 04             Ldar a1
    5/2: InitialValue(a0) → [stack:-7|t], live range: [5-12]
    7/7: FunctionEntryStackCheck
         ↳ lazy @-1 (4 live vars)
     16: ConstantGapMove(n8 → [rax|R|t])
╭──────9/10: BranchIfInt32Compare(LessThan) [v5/n2:[rax|R|t], v6/n3:[rcx|R|t]] b1 b2
│      ↓
│ Block b1 peeled (effects:)
│        ↱ eager @2 (5 live vars)
│ 12/13: Int32AddWithOverflow [v10/n11:[rax|R|w32], v11/n12:[rcx|R|w32]] → [rax|R|w32], live range: [12-13]
│  20/24: φᴵ r0 (n11, n21) → [rbx|R|w32]
╰─◄─13/14: JumpLoop b1
`;

test('a Maglev dump becomes blocks, nodes, inputs and edges', () => {
  const graph = parseGraph(DUMP)!;
  assert.deepEqual(
    graph.constants.map(c => [c.id, c.op, c.args]),
    [[5, 'HeapConstant', 'NativeContext[313]']],
  );
  assert.deepEqual(
    graph.blocks.map(b => [b.id, b.note, b.next]),
    [
      ['b0', '', ['b1', 'b2']],
      ['b1', 'peeled', ['b1']],
    ],
  );
  const [first, second] = graph.blocks;
  assert.deepEqual(first.rows[0], { kind: 'bytecode', offset: 0, text: 'Ldar a1' });
  const nodes = first.rows.flatMap(r => (r.kind === 'node' ? [r.node] : []));
  assert.deepEqual(
    nodes.map(n => [n.id, n.op, n.inputs, n.deopt]),
    [
      [2, 'InitialValue', [], ''],
      [7, 'FunctionEntryStackCheck', [], 'lazy'],
      [10, 'BranchIfInt32Compare', [2, 3], ''],
    ],
  );
  const [sum, phi] = second.rows.flatMap(r => (r.kind === 'node' ? [r.node] : []));
  assert.deepEqual([sum.inputs, sum.deopt, sum.at], [[11, 12], 'eager', '2']);
  assert.deepEqual([phi.op, phi.args, phi.inputs], ['φᴵ', 'r0', [11, 21]]);
});
