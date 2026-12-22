import { inner } from '../project.ts';
import { getJSON } from '../model/api.ts';
import { go } from '../router.tsx';
import { view } from '../state.ts';
import type { Calls, Edge, Fun, Named } from '../types.ts';
import { $ } from '../ui/dom.ts';
import { repaintMarks } from './code.ts';
import { columnOf } from './follow.ts';
import { closeRefs, Head, openSide } from './refs.tsx';

type Dir = 'up' | 'down';

interface Row {
  key: string;
  edge: Edge;
  depth: number;
  parent: Row | null;
  open: boolean;
  kids: Row[] | null;
  more: number;
  loading: boolean;
  failed: boolean;
}

interface State {
  root: Fun;
  dir: Dir;
  tops: Record<Dir, Row[]>;
  more: Record<Dir, number>;
  chosen: Row | null;
  filter: string;
  hideTests: boolean;
  hideValue: boolean;
}

const HOW: Record<Edge['how'], string> = { direct: '', template: 'template', virtual: 'virtual', value: 'valor' };
const SITES = 6;

let state: State | null = null,
  asked = 0;
const known = new Map<string, Promise<Calls | null>>();

const callsOf = (where: Record<string, string | number | undefined>) => {
  const key = JSON.stringify(where);
  let got = known.get(key);
  if (!got) {
    got = getJSON<Calls>('calls', where).catch(() => null);
    known.set(key, got);
    got.then(c => {
      if (!c) known.delete(key);
    });
  }
  return got;
};

const funWhere = (f: Fun) => ({ path: f.path, line: f.line, name: f.name });

const shortScope = (scope: string) => scope.split('::').findLast(x => x && x !== 'v8' && x !== 'internal' && x !== 'compiler' && x !== 'maglev' && x !== 'turboshaft') ?? '';

const rowsOf = (edges: Edge[], parent: Row | null): Row[] =>
  edges.map((edge, i) => ({ key: `${parent?.key ?? 'r'}.${i}`, edge, depth: (parent?.depth ?? -1) + 1, parent, open: false, kids: null, more: 0, loading: false, failed: false }));

function ancestors(row: Row) {
  const ids = new Set<number>([state!.root.id]);
  for (let r = row.parent; r; r = r.parent) ids.add(r.edge.fun.id);
  return ids;
}

const recursive = (row: Row) => ancestors(row).has(row.edge.fun.id);
const expandable = (row: Row) => !recursive(row) && (state!.dir === 'down' || row.edge.fun.callers > 0) && !(row.kids && !row.kids.length);

function hidden(row: Row) {
  const s = state!;
  if (s.hideTests && inner(row.edge.fun.path).startsWith('test/')) return true;
  if (s.hideValue && row.edge.how === 'value') return true;
  if (row.depth === 0 && s.filter) {
    const q = s.filter.toLowerCase(),
      f = row.edge.fun;
    return !(f.name.toLowerCase().includes(q) || f.scope.toLowerCase().includes(q));
  }
  return false;
}

function visible(): Row[] {
  const out: Row[] = [];
  const walk = (rows: Row[]) => {
    for (const r of rows) {
      if (hidden(r)) continue;
      out.push(r);
      if (r.open && r.kids) walk(r.kids);
    }
  };
  walk(state!.tops[state!.dir]);
  return out;
}

const target = (row: Row) => (state!.dir === 'up' ? (row.parent?.edge.fun ?? state!.root).name : row.edge.fun.name);

function Lit({ text, name }: { text: string; name: string }) {
  const m = new RegExp(`\\b${name.replace(/\W/g, '\\$&')}\\b`).exec(text);
  if (!m) return <code>{text}</code>;
  return (
    <code>
      {text.slice(0, m.index)}
      <b>{name}</b>
      {text.slice(m.index + name.length)}
    </code>
  );
}

function Sites({ row }: { row: Row }) {
  const sites = row.edge.sites,
    name = target(row);
  return (
    <div class="calls-sites" style={`--depth:${row.depth}`}>
      {sites.slice(0, SITES).map(s => (
        <a class="calls-site" href={`/${s.path}#L${s.line}`} data-path={s.path} data-line={s.line} data-col={s.col} title={`${s.path}:${s.line}`}>
          <span>{s.line}</span>
          <Lit text={s.text} name={name} />
        </a>
      ))}
      {sites.length > SITES && (
        <p class="calls-note">
          +{sites.length - SITES} {sites.length - SITES === 1 ? 'chamada' : 'chamadas'} nesta função
        </p>
      )}
    </div>
  );
}

function RowView({ row }: { row: Row }) {
  const f = row.edge.fun,
    scope = shortScope(f.scope),
    loop = recursive(row),
    can = expandable(row),
    chosen = state!.chosen === row;
  return (
    <div
      class={`calls-row${chosen ? ' on' : ''}`}
      role="treeitem"
      data-key={row.key}
      data-how={row.edge.how}
      aria-level={row.depth + 1}
      aria-selected={chosen ? 'true' : 'false'}
      aria-expanded={can ? String(row.open) : false}
      aria-busy={row.loading ? 'true' : false}
      style={`--depth:${row.depth}`}
    >
      <i class={`calls-chev${can ? '' : ' none'}`} />
      <span class="calls-name" title={`${f.scope}::${f.name}\n${f.path}:${f.line}`}>
        {scope && <span>{scope}::</span>}
        <b>{f.name}</b>
      </span>
      {HOW[row.edge.how] && <em class="calls-how">{HOW[row.edge.how]}</em>}
      {row.edge.count > 1 && <span class="calls-times">×{row.edge.count}</span>}
      {loop ? (
        <span class="calls-loop">↻ recursivo</span>
      ) : (
        <span class="calls-count" title={`${f.callers.toLocaleString('pt-BR')} ${f.callers === 1 ? 'chamada recebida' : 'chamadas recebidas'}`}>
          {f.callers.toLocaleString('pt-BR')}
        </span>
      )}
    </div>
  );
}

function List() {
  const s = state!,
    rows = visible(),
    out: Node[] = [];
  for (const r of rows) {
    out.push(<RowView row={r} />);
    if (s.chosen === r && r.edge.sites.length) out.push(<Sites row={r} />);
    if (r.open && r.loading)
      out.push(
        <p class="calls-note calls-wait" style={`--depth:${r.depth + 1}`}>
          Carregando…
        </p>,
      );
    if (r.open && r.failed)
      out.push(
        <p class="calls-note" style={`--depth:${r.depth + 1}`}>
          Não consegui abrir esta função.
        </p>,
      );
    if (r.open && r.more > 0)
      out.push(
        <p class="calls-note" style={`--depth:${r.depth + 1}`}>
          +{r.more.toLocaleString('pt-BR')} funções
        </p>,
      );
  }
  if (!rows.length)
    out.push(<p class="refs-none">{s.tops[s.dir].length ? 'Nada com esses filtros.' : s.dir === 'up' ? 'Ninguém chama esta função no índice.' : 'Esta função não chama nada no índice.'}</p>);
  if (s.more[s.dir] > 0) out.push(<p class="calls-note">+{s.more[s.dir].toLocaleString('pt-BR')} funções</p>);
  return <>{out}</>;
}

function Trail() {
  const s = state!,
    chain: Fun[] = [];
  for (let r = s.chosen; r; r = r.parent) chain.push(r.edge.fun);
  const all = [s.root, ...chain.reverse()];
  return (
    <>
      {all.map((f, i) => (
        <>
          {i > 0 && <i>{s.dir === 'up' ? '←' : '→'}</i>}
          <button type="button" data-depth={i - 1}>
            {f.name}
          </button>
        </>
      ))}
    </>
  );
}

function draw(keepScroll = true) {
  const host = $('calls'),
    s = state;
  if (!s || host.hidden) return;
  const list = host.querySelector<HTMLElement>('.calls-list');
  if (!list) return;
  const top = list.scrollTop;
  list.replaceChildren(<List />);
  host.querySelector('.calls-trail')!.replaceChildren(<Trail />);
  for (const b of host.querySelectorAll<HTMLElement>('.calls-tabs button')) b.setAttribute('aria-selected', String(b.dataset.dir === s.dir));
  if (keepScroll) list.scrollTop = top;
  list.querySelector('.calls-row.on')?.scrollIntoView({ block: 'nearest' });
}

async function expand(row: Row) {
  if (!expandable(row)) return;
  row.open = true;
  if (row.kids) return draw();
  row.loading = true;
  draw();
  const dir = state!.dir,
    got = await callsOf(funWhere(row.edge.fun));
  row.loading = false;
  if (!got) row.failed = true;
  else {
    row.kids = rowsOf(dir === 'up' ? got.callers : got.callees, row);
    row.more = got.more;
  }
  draw();
}

function collapse(row: Row) {
  row.open = false;
  draw();
}

function choose(row: Row | null) {
  if (!state) return;
  state.chosen = row;
  draw();
}

function openSite(a: HTMLElement) {
  const line = +a.dataset.line!,
    name = a.querySelector('b')?.textContent ?? '';
  for (const x of $('calls').querySelectorAll('.calls-site.on')) x.classList.remove('on');
  a.classList.add('on');
  go(a.dataset.path!, line, { col: +a.dataset.col! }).then(() => {
    if (!view.file || !name) return;
    view.word = name;
    repaintMarks();
  });
}

function flip(dir?: Dir) {
  if (!state) return;
  state.dir = dir ?? (state.dir === 'up' ? 'down' : 'up');
  state.chosen = null;
  draw(false);
  const list = $('calls').querySelector<HTMLElement>('.calls-list');
  if (list) list.scrollTop = 0;
}

function onKey(e: KeyboardEvent) {
  const s = state;
  if (!s || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target instanceof HTMLInputElement && e.key !== 'ArrowDown' && e.key !== 'Tab') return;
  const rows = visible(),
    i = s.chosen ? rows.indexOf(s.chosen) : -1,
    row = s.chosen;
  const act = (fn: () => unknown) => {
    e.preventDefault();
    e.stopPropagation();
    fn();
  };
  if (e.key === 'Tab') return act(() => flip());
  if (e.key === 'ArrowDown')
    return act(() => {
      $('calls').querySelector<HTMLElement>('.calls-list')!.focus();
      choose(rows[Math.min(rows.length - 1, i + 1)] ?? null);
    });
  if (e.key === 'ArrowUp') return act(() => choose(rows[Math.max(0, i - 1)] ?? null));
  if (!row) return;
  if (e.key === 'ArrowRight') return act(() => (row.open && row.kids?.length ? choose(row.kids.find(k => !hidden(k)) ?? row) : expand(row)));
  if (e.key === 'ArrowLeft') return act(() => (row.open ? collapse(row) : row.parent && choose(row.parent)));
  if (e.key === 'Enter')
    return act(() => {
      const a = $('calls').querySelector<HTMLElement>('.calls-site');
      if (a) openSite(a);
    });
}

function onClick(e: MouseEvent) {
  const t = e.target as Element;
  if (t.closest('.refs-close')) return closeRefs();
  const tab = t.closest<HTMLElement>('.calls-tabs button');
  if (tab) return flip(tab.dataset.dir as Dir);
  const crumb = t.closest<HTMLElement>('.calls-trail button');
  if (crumb && state) {
    let r = state.chosen,
      depth = +crumb.dataset.depth!;
    while (r && r.depth > depth) r = r.parent;
    return choose(depth < 0 ? null : r);
  }
  const site = t.closest<HTMLElement>('.calls-site');
  if (site) {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
    e.preventDefault();
    return openSite(site);
  }
  const el = t.closest<HTMLElement>('.calls-row');
  if (!el || !state) return;
  const row = visible().find(r => r.key === el.dataset.key);
  if (!row) return;
  $('calls').querySelector<HTMLElement>('.calls-list')!.focus({ preventScroll: true });
  if (t.closest('.calls-chev') || state.chosen === row) return row.open ? collapse(row) : expand(row);
  choose(row);
}

const Panel = ({ calls }: { calls: Calls }) => {
  const f = calls.root,
    scope = shortScope(f.scope);
  return (
    <>
      <Head label="Chamadas" name={(scope ? `${scope}::` : '') + f.name} />
      <div class="calls-tabs" role="tablist">
        <button type="button" role="tab" data-dir="up">
          Quem chama <i>↑</i>
          <small>{calls.callers.length + calls.more}</small>
        </button>
        <button type="button" role="tab" data-dir="down">
          O que chama <i>↓</i>
          <small>{calls.callees.length}</small>
        </button>
      </div>
      <div class="calls-tools">
        <input
          class="calls-filter"
          placeholder="Filtrar funções"
          aria-label="Filtrar funções"
          autocomplete="off"
          spellcheck={false}
          onInput={e => {
            state!.filter = (e.currentTarget as HTMLInputElement).value.trim();
            draw(false);
          }}
        />
        <label>
          <input
            type="checkbox"
            class="calls-tests"
            onChange={e => {
              state!.hideTests = (e.currentTarget as HTMLInputElement).checked;
              draw();
            }}
          />{' '}
          Sem test/
        </label>
        <label>
          <input
            type="checkbox"
            class="calls-values"
            onChange={e => {
              state!.hideValue = (e.currentTarget as HTMLInputElement).checked;
              draw();
            }}
          />{' '}
          Sem valor
        </label>
      </div>
      <p class="calls-trail" />
      <div class="calls-list refs-list" role="tree" tabindex="0" aria-label="Árvore de chamadas" />
    </>
  );
};

export async function openCalls(at: Named, from: string) {
  openSide('calls');
  const n = ++asked,
    host = $('calls');
  host.setAttribute('aria-busy', 'true');
  const calls = await callsOf({ name: at.name, qual: at.qual, path: from, line: at.line, ...columnOf(at) });
  if (n !== asked || host.hidden) return;
  host.removeAttribute('aria-busy');
  if (!calls) {
    state = null;
    host.replaceChildren(
      <>
        <Head label="Chamadas" name={at.name} />
        <div class="refs-list">
          <p class="refs-none">Não achei uma função com esse nome no índice exato.</p>
        </div>
      </>,
    );
    return;
  }
  state = {
    root: calls.root,
    dir: calls.callers.length || !calls.callees.length ? 'up' : 'down',
    tops: { up: [], down: [] },
    more: { up: calls.more, down: 0 },
    chosen: null,
    filter: '',
    hideTests: false,
    hideValue: false,
  };
  state.tops.up = rowsOf(calls.callers, null);
  state.tops.down = rowsOf(calls.callees, null);
  host.replaceChildren(<Panel calls={calls} />);
  draw(false);
  host.querySelector<HTMLElement>('.calls-list')!.focus({ preventScroll: true });
}

export function listenToCalls() {
  $('calls').addEventListener('click', onClick);
  $('calls').addEventListener('keydown', onKey);
}
