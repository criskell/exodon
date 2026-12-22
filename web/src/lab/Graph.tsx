import type { Run } from '../types.ts';
import { urlOf } from '../ui/dom.ts';
import { symbolURL } from '../ui/format.ts';
import type { Block, Graph, GraphNode } from './maglev.ts';

const CH = 7.9,
  ROW = 22,
  HEAD = 32,
  PAD = 10,
  GAP_X = 36,
  GAP_Y = 46,
  LANE = 16,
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
        const sx = p.x + (p.w * (k + 1)) / (n + 1),
          sy = p.y + p.h,
          tx = t.x + t.w / 2,
          ty = t.y,
          mid = (sy + ty) / 2;
        forward.push(`M${sx},${sy} C${sx},${mid} ${tx},${mid} ${tx},${ty - 4}`);
        if (n > 1) tags.push({ x: sx + (k ? 8 : -30), y: sy + 16, text: BRANCH[k] ?? '' });
      } else {
        const lane = width + 18 + LANE * lanes++,
          sy = p.y + p.h - 14,
          ty = t.y + 15,
          sx = p.x + p.w,
          tx = t.x + t.w;
        back.push(`M${sx},${sy} H${lane - 8} Q${lane},${sy} ${lane},${sy - 8} V${ty + 8} Q${lane},${ty} ${lane - 8},${ty} H${tx + 4}`);
        tags.push({ x: lane + 6, y: (sy + ty) / 2, text: 'laço' });
      }
    });
  }
  return { placed, forward, back, tags, width: width + (lanes ? 18 + LANE * lanes + 30 : 0), height };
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
      <div class="g-canvas" style={`width:${width}px;height:${height + 8}px`}>
        <svg width={width} height={height + 8} aria-hidden="true">
          <defs>
            <marker id="g-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
              <path d="M0,0 L8,4 L0,8 z" />
            </marker>
          </defs>
          {forward.map(d => (
            <path class="g-edge" d={d} marker-end="url(#g-arrow)" />
          ))}
          {back.map(d => (
            <path class="g-edge g-back" d={d} marker-end="url(#g-arrow)" />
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
