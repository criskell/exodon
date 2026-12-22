export interface GraphNode {
  id: number;
  op: string;
  args: string;
  inputs: number[];
  deopt: '' | 'eager' | 'lazy';
  at: string;
}

export type Row = { kind: 'node'; node: GraphNode } | { kind: 'bytecode'; offset: number; text: string };

export interface Block {
  id: string;
  note: string;
  rows: Row[];
  next: string[];
}

export interface Graph {
  constants: GraphNode[];
  blocks: Block[];
}

const DRAWING = /^[\s│╭╰─►◄▼↓┃]*/;
const NODE = /^(\d+)\/(\d+): (.+)$/;
const MOVE = /^\d+: (?:Constant)?GapMove\b/;
const BLOCK = /^Block (b\d+)\s*(.*)$/;
const BYTECODE = /^(\d+) : (?:[0-9a-f]{2} )+\s*(.+)$/;
const DEOPT = /^[↱↳] (eager|lazy) @(-?\d+)/;

function constant(raw: string) {
  const object = /<([^>]+)>/.exec(raw)?.[1];
  if (!object) return raw;
  return object.replace(/\s*\(sfi = [^)]*\)/, '').replace(/^String\[\d+\]: /, '');
}

function parseNode(id: number, rest: string): GraphNode {
  const body = rest.split(' → ')[0].split(', live range')[0];
  const op = /^[^\s([]+/.exec(body)?.[0] ?? body;
  let after = body.slice(op.length);
  let args = '';
  const call = /^\(((?:[^()]|\([^)]*\))*)\)/.exec(after);
  if (call) {
    args = call[1];
    after = after.slice(call[0].length);
  }
  const inputs = [...after.matchAll(/v-?\d+\/n(\d+)/g)].map(m => +m[1]);
  if (op.startsWith('φ')) {
    const phi = /^\s*(\S+)\s*\(([^)]*)\)/.exec(after);
    if (phi) {
      args = phi[1];
      inputs.push(...[...phi[2].matchAll(/n(\d+)/g)].map(m => +m[1]));
    }
  }
  if (op.endsWith('Constant')) args = constant(args);
  return { id, op, args, inputs, deopt: '', at: '' };
}

export function parseGraph(text: string): Graph | null {
  const start = text.indexOf('\nGraph\n');
  if (start < 0) return null;
  const graph: Graph = { constants: [], blocks: [] };
  let block: Block | null = null,
    eager: string | null = null,
    last: GraphNode | null = null;
  for (const raw of text.slice(start + 7).split('\n')) {
    const line = raw.replace(DRAWING, '').trim();
    if (!line || line.startsWith('0x') || line.startsWith('with ') || line.startsWith('- ')) continue;
    if (line.startsWith('-----')) break;
    const opened = BLOCK.exec(line);
    if (opened) {
      block = { id: opened[1], note: opened[2].replace(/\(effects:.*$/, '').trim(), rows: [], next: [] };
      graph.blocks.push(block);
      continue;
    }
    const deopt = DEOPT.exec(line);
    if (deopt) {
      if (deopt[1] === 'eager') eager = deopt[2];
      else if (last && !last.deopt) Object.assign(last, { deopt: 'lazy', at: deopt[2] });
      continue;
    }
    if (MOVE.test(line)) continue;
    const node = NODE.exec(line);
    if (node) {
      const parsed = parseNode(+node[2], node[3]);
      if (eager !== null) Object.assign(parsed, { deopt: 'eager', at: eager });
      eager = null;
      last = parsed;
      if (!block) {
        graph.constants.push(parsed);
        continue;
      }
      block.rows.push({ kind: 'node', node: parsed });
      const targets = [...node[3].split(' → ')[0].matchAll(/\s(b\d+)\b/g)].map(m => m[1]);
      if (targets.length) block.next = targets;
      continue;
    }
    const code = BYTECODE.exec(line);
    if (code && block) {
      const op = code[2].replace(/,?\s*(?:EmbeddedFeedback|FBV)\[[^\]]*\]/g, '').trim();
      block.rows.push({ kind: 'bytecode', offset: +code[1], text: op });
    }
  }
  return graph.blocks.length ? graph : null;
}
