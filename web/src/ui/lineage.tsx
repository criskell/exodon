import type { Def, Lineage } from '../types.ts';
import { urlOf } from './dom.ts';
import { count } from './format.ts';

interface Node {
  def: Def;
  kids: Node[];
}

function treeOf(derived: Lineage['derived']): Node[] {
  const roots: Node[] = [],
    path: Node[] = [];
  for (const { depth, class: def } of derived) {
    const node = { def, kids: [] };
    path.length = depth - 1;
    (path[depth - 2]?.kids ?? roots).push(node);
    path[depth - 1] = node;
  }
  return sorted(roots);
}

const size = (n: Node): number => n.kids.reduce((s, k) => s + 1 + size(k), 0);

function sorted(nodes: Node[]): Node[] {
  const sizes = new Map(nodes.map(n => [n, size(n)]));
  for (const n of nodes) sorted(n.kids);
  return nodes.sort((a, b) => sizes.get(b)! - sizes.get(a)! || a.def.name.localeCompare(b.def.name));
}

const ClassLink = ({ def }: { def: Def }) => (
  <a href={urlOf(def.path, def.line)} title={def.path}>
    {def.name}
  </a>
);

function Branch({ node }: { node: Node }) {
  if (!node.kids.length)
    return (
      <li class="leaf">
        <ClassLink def={node.def} />
      </li>
    );
  return (
    <li>
      <details>
        <summary>
          <ClassLink def={node.def} />
          <span>{size(node)}</span>
        </summary>
        <ul>
          {node.kids.map(k => (
            <Branch node={k} />
          ))}
        </ul>
      </details>
    </li>
  );
}

export function LineageView({ lineage }: { lineage: Lineage }) {
  const roots = treeOf(lineage.derived),
    chain = [...lineage.bases].reverse();
  return (
    <div class="lineage">
      <h3>Herda de</h3>
      {chain.length ? (
        <p class="lineage-chain">
          {chain.map(d => (
            <>
              <ClassLink def={d} />
              <i>›</i>
            </>
          ))}
          <strong>{lineage.class.name}</strong>
        </p>
      ) : (
        <p class="lineage-none">Nenhuma classe acima de {lineage.class.name}.</p>
      )}
      <h3>
        Herdada por<span>{lineage.derived.length + lineage.more || ''}</span>
      </h3>
      {roots.length ? (
        <ul class="lineage-tree">
          {roots.map(n => (
            <Branch node={n} />
          ))}
        </ul>
      ) : (
        <p class="lineage-none">Nenhuma classe herda de {lineage.class.name}.</p>
      )}
      {lineage.more > 0 && <p class="lineage-none">Mais {count(lineage.more, 'classe', 'classes')} não mostradas.</p>}
    </div>
  );
}
