import type { Run } from '../types.ts';
import { urlOf } from '../ui/dom.ts';
import { symbolURL } from '../ui/format.ts';
import type { Block, Graph, GraphNode } from './maglev.ts';

const CH = 8.1,
  ROW = 22,
  HEAD = 38,
  PAD = 10,
  GAP_X = 48,
  GAP_Y = 64,
  LANE = 18,
  MIN_W = 190,
  MAX_W = 460;

interface Placed {
  block: Block;
  index: number;
  layer: number;
  col: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

const label = (n: GraphNode) => `n${n.id} ${n.op}${n.args ? `(${n.args})` : ''}${n.inputs.length ? ` ${n.inputs.map(i => `n${i}`).join(', ')}` : ''}`;

function place(graph: Graph) {
  const index = new Map(graph.blocks.map((b, i) => [b.id, i]));
  const placed: Placed[] = graph.blocks.map((block, i) => {
    const widest = Math.max(block.id.length + block.note.length + 4, ...block.rows.map(r => (r.kind === 'node' ? label(r.node).length + (r.node.deopt ? 10 : 4) : r.text.length + 7)));
    return { block, index: i, layer: 0, col: -1, x: 0, y: 0, w: Math.min(MAX_W, Math.max(MIN_W, widest * CH + 2 * PAD)), h: HEAD + block.rows.length * ROW + PAD };
  });
  const taken = new Set<string>();
  const claim = (p: Placed, col: number) => {
    while (taken.has(`${p.layer}:${col}`)) col++;
    p.col = col;
    taken.add(`${p.layer}:${col}`);
  };
  for (const p of placed) {
    for (const id of p.block.next) {
      const t = placed[index.get(id) ?? -1];
      if (t && t.index > p.index) t.layer = Math.max(t.layer, p.layer + 1);
    }
  }
  const order = [...placed].sort((a, b) => a.layer - b.layer || a.index - b.index);
  const wanted = new Map<Placed, number>();
  for (const p of order) {
    claim(p, wanted.get(p) ?? 0);
    p.block.next.forEach((id, k) => {
      const t = placed[index.get(id) ?? -1];
      if (!t || t.index <= p.index) return;
      const col = p.col + (p.block.next.length > 1 ? k : 0);
      wanted.set(t, Math.min(wanted.get(t) ?? Infinity, col));
    });
  }
  const colW: number[] = [],
    rowH: number[] = [];
  for (const p of placed) {
    colW[p.col] = Math.max(colW[p.col] ?? 0, p.w);
    rowH[p.layer] = Math.max(rowH[p.layer] ?? 0, p.h);
  }
  const colX = colW.map((_, i) => colW.slice(0, i).reduce((s, w) => s + (w ?? 0) + GAP_X, 0));
  const rowY = rowH.map((_, i) => rowH.slice(0, i).reduce((s, h) => s + (h ?? 0) + GAP_Y, 0));
  for (const p of placed) {
    p.x = colX[p.col] + ((colW[p.col] ?? p.w) - p.w) / 2;
    p.y = rowY[p.layer];
  }
  const width = colX.length ? colX[colX.length - 1] + (colW[colW.length - 1] ?? 0) : 0,
    height = rowY.length ? rowY[rowY.length - 1] + (rowH[rowH.length - 1] ?? 0) : 0;
  return { placed, index, width, height };
}

const BRANCH = ['sim', 'não'];

type P = [number, number];

function stairs(points: P[], u = 4) {
  const p = points.filter((q, i) => !i || Math.abs(q[0] - points[i - 1][0]) + Math.abs(q[1] - points[i - 1][1]) >= 1);
  const dir = (a: P, b: P): P => [Math.sign(b[0] - a[0]), Math.sign(b[1] - a[1])];
  const len = (a: P, b: P) => Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);
  const out: P[] = [p[0]];
  for (let i = 1; i < p.length - 1; i++) {
    const a = dir(p[i - 1], p[i]),
      b = dir(p[i], p[i + 1]),
      [x, y] = p[i];
    if ((a[0] === b[0] && a[1] === b[1]) || Math.min(len(p[i - 1], p[i]), len(p[i], p[i + 1])) < 4 * u) {
      out.push([x, y]);
      continue;
    }
    const at = (m: number, n: number): P => [x - a[0] * m * u + b[0] * n * u, y - a[1] * m * u + b[1] * n * u];
    out.push(at(2, 0), at(2, 1), at(1, 1), at(1, 2), at(0, 2));
  }
  out.push(p[p.length - 1]);
  return `M${out.map(q => q.join(',')).join('L')}`;
}

function edges(graph: Graph) {
  const { placed, index, width, height } = place(graph);
  const forward: string[] = [],
    back: string[] = [],
    tags: { x: number; y: number; text: string }[] = [];
  let lanes = 0;
  for (const p of placed) {
    const n = p.block.next.length;
    p.block.next.forEach((id, k) => {
      const t = placed[index.get(id) ?? -1];
      if (!t) return;
      if (t.index > p.index) {
        const sx = Math.round(p.x + (p.w * (k + 1)) / (n + 1)),
          sy = p.y + p.h + 10,
          tx = Math.round(t.x + t.w / 2),
          ty = t.y,
          mid = Math.round(sy + (ty - sy) / 2);
        forward.push(
          stairs(
            Math.abs(sx - tx) < 2
              ? [
                  [tx, sy],
                  [tx, ty - 2],
                ]
              : [
                  [sx, sy],
                  [sx, mid],
                  [tx, mid],
                  [tx, ty - 2],
                ],
          ),
        );
        if (n > 1) tags.push({ x: sx + 8, y: sy + 12, text: BRANCH[k] ?? '' });
      } else {
        const lane = width + 24 + LANE * lanes++,
          sy = p.y + p.h - 16,
          ty = t.y + 16,
          sx = p.x + p.w,
          tx = t.x + t.w;
        back.push(
          stairs([
            [sx, sy],
            [lane, sy],
            [lane, ty],
            [tx + 2, ty],
          ]),
        );
        tags.push({ x: lane + 8, y: (sy + ty) / 2, text: 'laço' });
      }
    });
  }
  return { placed, forward, back, tags, width: width + (lanes ? 24 + LANE * lanes + 40 : 0), height };
}

const opLink = (op: string, run: Run) => {
  const at = run.names[op];
  return at ? urlOf(at.path, at.line) : symbolURL(op);
};

function NodeRow({ node, run }: { node: GraphNode; run: Run }) {
  const tip =
    node.deopt === 'eager'
      ? `Verifica uma aposta de tipo; se falhar, desotimiza e volta ao bytecode @${node.at}`
      : node.deopt === 'lazy'
        ? `Pode invalidar o código; a desotimização acontece ao voltar para cá (@${node.at})`
        : undefined;
  return (
    <li class={`gn${node.deopt ? ' risky' : ''}`} data-n={String(node.id)} data-in={node.inputs.join(' ')}>
      <i>n{node.id}</i>
      <a class="op" data-name={node.op} href={opLink(node.op, run)}>
        {node.op}
      </a>
      {node.args && <span class="args">({node.args})</span>}
      {node.inputs.length > 0 && <span class="ins">{node.inputs.map(i => `n${i}`).join(' ')}</span>}
      {tip && (
        <b class="dx" title={tip}>
          @{node.at}
        </b>
      )}
    </li>
  );
}

export function GraphView({ graph, run }: { graph: Graph; run: Run }) {
  const { placed, forward, back, tags, width, height } = edges(graph);
  return (
    <div class="lab-graph">
      {graph.constants.length > 0 && (
        <ul class="g-constants" aria-label="Constantes">
          {graph.constants.map(c => (
            <li class="gn" data-n={String(c.id)} data-in="">
              <i>n{c.id}</i>
              <span>{c.args || c.op}</span>
            </li>
          ))}
        </ul>
      )}
      <div class="g-canvas" style={`width:${width}px;height:${height + 12}px`}>
        <svg width={width} height={height + 12} aria-hidden="true">
          <defs>
            <marker id="g-arrow" class="px-arrow" viewBox="0 0 12 20" refX="12" refY="10" markerWidth="12" markerHeight="20" markerUnits="userSpaceOnUse" orient="auto">
              <path d="M0,0H4V4H8V8H12V12H8V16H4V20H0Z" />
            </marker>
            <pattern id="g-dust" class="px-dust" width="16" height="12" patternUnits="userSpaceOnUse">
              <path d="M0,0h4v4h-4zM8,0h4v4h-4zM4,4h4v4h-4zM12,8h4v4h-4z" />
            </pattern>
            <marker id="g-back" class="px-arrow back" viewBox="0 0 12 20" refX="12" refY="10" markerWidth="12" markerHeight="20" markerUnits="userSpaceOnUse" orient="auto">
              <path d="M0,0H4V4H8V8H12V12H8V16H4V20H0Z" />
            </marker>
          </defs>
          {placed.map(p => (
            <rect x={p.x + 4} y={p.y + p.h} width={p.w - 8} height="10" fill="url(#g-dust)" />
          ))}
          {forward.map(d => (
            <path class="px-wire" d={d} marker-end="url(#g-arrow)" />
          ))}
          {back.map(d => (
            <path class="px-wire back" d={d} marker-end="url(#g-back)" />
          ))}
        </svg>
        {tags.map(t => (
          <span class={`g-tag${t.text === 'laço' ? ' loop' : ''}`} style={`left:${t.x}px;top:${t.y - 11}px`}>
            {t.text}
          </span>
        ))}
        {placed.map(p => (
          <section class="g-block" data-block={p.block.id} style={`left:${p.x}px;top:${p.y}px;width:${p.w}px;height:${p.h}px`}>
            <div class="g-head">
              {p.block.id}
              {p.block.note && <span>{p.block.note}</span>}
            </div>
            <ol>
              {p.block.rows.map(r =>
                r.kind === 'node' ? (
                  <NodeRow node={r.node} run={run} />
                ) : (
                  <li class="gb" title="A instrução de bytecode que os nós abaixo implementam">
                    <i>@{r.offset}</i>
                    <span>{r.text}</span>
                  </li>
                ),
              )}
            </ol>
          </section>
        ))}
      </div>
    </div>
  );
}

export function lightGraph(row: HTMLElement | null) {
  const graph = row?.closest<HTMLElement>('.lab-graph');
  for (const el of document.querySelectorAll('.lab-graph .lit, .lab-graph .feeds, .lab-graph .fed')) el.classList.remove('lit', 'feeds', 'fed');
  if (!row || !graph) return;
  const id = row.dataset.n!,
    inputs = new Set((row.dataset.in ?? '').split(' ').filter(Boolean));
  row.classList.add('lit');
  for (const el of graph.querySelectorAll<HTMLElement>('.gn[data-n]')) {
    if (inputs.has(el.dataset.n!)) el.classList.add('feeds');
    if ((el.dataset.in ?? '').split(' ').includes(id)) el.classList.add('fed');
  }
}
