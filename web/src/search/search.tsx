import { booted } from '../boot.ts';
import { KNOWN_AS } from '../data/stages.ts';
import { getJSON, query } from '../model/api.ts';
import { familiesOf } from '../model/files.ts';
import { matchFiles, subsystem } from '../model/match.ts';
import { essentialsOf } from '../model/relevance.ts';
import { loaded } from '../model/source.ts';
import { title, tools } from '../reader/Header.tsx';
import { recent, remember, visit } from '../router.tsx';
import { begin, byName, repo } from '../state.ts';
import type { Choice, Def, Family, Hits as Found, HitFile, Params } from '../types.ts';
import { $, baseName, closest, dirName, urlOf } from '../ui/dom.ts';
import { count } from '../ui/format.ts';
import { Hits } from '../ui/hits.tsx';
import { fileIcon, icon } from '../ui/icons.tsx';
import type { Child } from '../ui/jsx-runtime.ts';
import { raw } from '../ui/jsx-runtime.ts';
import { extLinks } from '../ui/names.tsx';
import { OrderSwitch } from '../ui/order.tsx';
import { calm, motion, page } from '../ui/page.ts';
import { ask } from './ask.ts';
import { filesNamed, foldersNamed, innerChoices, lastFile, locator } from './locator.ts';
import { peek } from './peek.ts';

interface Asked extends Params {
  q: string;
  path?: string;
  re?: boolean;
  case?: boolean;
  tests?: boolean;
  only?: string;
  within?: string;
}

const ONLY: [value: string, label: string][] = [
  ['', 'Tudo'],
  ['calls', 'Chamadas'],
  ['defs', 'Definições'],
  ['code', 'Código'],
  ['comments', 'Comentários'],
];
const TYPED = /^(calls|defs|code|comments):(.*)$/;

const SYNTAX: [key: string, sample: string, what: string][] = [
  ['file', 'file:regex', 'Só em arquivos cujo caminho bate com a regex'],
  ['-file', '-file:regex', 'Fora dos arquivos cujo caminho bate com a regex'],
  ['lang', 'lang:cpp', 'Só numa linguagem: cpp, torque, js, python ou gn'],
  ['case', 'case:yes', 'Diferenciar maiúsculas'],
  ['quote', '"trecho exato"', 'Procura o trecho entre aspas, com espaços'],
  ['only', 'calls:Nome', 'Só chamadas; também defs:, code: e comments:'],
  ['in', 'in:Função', 'Só dentro de funções ou classes com esse nome'],
];

function markSyntax(q: string) {
  const used = new Set<string>();
  for (const w of q.split(/\s+/)) {
    const m = /^(-?file|lang|case|in|calls|defs|code|comments):/.exec(w);
    if (m) used.add(/^(calls|defs|code|comments)$/.test(m[1]) ? 'only' : m[1]);
  }
  if (/"[^"]+"/.test(q)) used.add('quote');
  for (const el of $('s-syntax')?.children ?? []) el.classList.toggle('on', used.has((el as HTMLElement).dataset.key!));
}

export function typedFilters(q: string) {
  let only = '',
    within = '';
  const words = q
    .split(/\s+/)
    .filter(Boolean)
    .flatMap(w => {
      const inside = /^in:(.*)$/.exec(w);
      if (inside) {
        within = inside[1];
        return [];
      }
      const kind = TYPED.exec(w);
      if (kind) {
        only = kind[1];
        return kind[2] ? [kind[2]] : [];
      }
      return [w];
    });
  return { q: words.join(' '), only, within, typed: !!(only || within) };
}

const chosenOnly = () => $('s-only')?.querySelector('[aria-pressed=true]')?.getAttribute('data-only') ?? '';

function showOnly(value: string) {
  for (const b of $('s-only')?.querySelectorAll('button') ?? []) b.setAttribute('aria-pressed', String(b.dataset.only === value));
}

export let searchAbort: AbortController | undefined;
export const results = { searching: false, chosen: 0, asked: '', most: 8, layers: new Map<string, HitFile[]>() };
export const searchParams = (): Asked => ({
  q: $('q').value,
  path: $('s-path')?.value,
  re: $('s-re')?.checked,
  case: $('s-case')?.checked,
  tests: $('s-tests')?.checked,
  only: chosenOnly(),
  within: $('s-within')?.value,
});

const Option = ({ id, children }: { id: string; children: Child }) => (
  <label class="option">
    <input type="checkbox" id={id} /> {children}
  </label>
);

const SearchPage = () => (
  <>
    <h1 id="asked" />
    <div id="found" />
    <form id="options" onInput={() => runSearch()} onSubmit={e => e.preventDefault()}>
      <h2 id="status" role="status" />
      <div class="order" id="s-only" role="group" aria-label="Mostrar só">
        {ONLY.map(([value, label]) => (
          <button
            type="button"
            data-only={value}
            aria-pressed={!value}
            onClick={() => {
              showOnly(value);
              runSearch();
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <Option id="s-re">Regex</Option>
      <Option id="s-case">Diferenciar maiúsculas</Option>
      <Option id="s-tests">Incluir testes</Option>
      <input id="s-path" placeholder="Só em caminhos com…" aria-label="Só em caminhos com" autocomplete="off" spellcheck="false" />
      <input id="s-within" placeholder="Dentro de função…" aria-label="Só dentro de funções ou classes com" autocomplete="off" spellcheck="false" />
      <p class="s-syntax" id="s-syntax">
        {SYNTAX.map(([key, sample, what]) => (
          <span data-key={key} title={what}>
            <code>{sample}</code>
          </span>
        ))}
      </p>
    </form>
    <p id="spread" />
    <div id="lines" />
  </>
);

export function drawSearch(p: Record<string, string>) {
  begin();
  page(<SearchPage />, 'Procurar');
  $('s-path')!.value = p.path || '';
  $('s-within')!.value = p.within || '';
  showOnly(p.only || '');
  for (const k of ['re', 'case', 'tests'] as const) $(`s-${k}`)!.checked = p[k] === 'true';
}

export async function openSearch(p: Record<string, string>, top?: number) {
  $('q').value = p.q || '';
  motion.shown = true;
  drawSearch(p);
  $('q').focus();
  await runSearch();
  if (top) scrollTo(0, top);
}

export const KINDS: Record<string, string> = {
  function: 'função',
  class: 'classe',
  enumerator: 'valor de enum',
  member: 'campo',
  variable: 'variável',
  typedef: 'tipo',
  using: 'tipo',
  alias: 'tipo',
  type: 'tipo',
  builtin: 'builtin',
  namespace: 'namespace',
};

export function Lit({ name, q }: { name: string; q?: string }): Node {
  const low = name.toLowerCase(),
    want = (q || '').toLowerCase().replace(/\s+/g, ''),
    at = want ? low.indexOf(want) : -1;
  if (!want) return <>{name}</>;
  if (at >= 0)
    return (
      <>
        {name.slice(0, at)}
        <u>{name.slice(at, at + want.length)}</u>
        {name.slice(at + want.length)}
      </>
    );
  const parts: Child[] = [];
  let k = 0;
  for (let i = 0; i < name.length; i++) {
    const hit = k < want.length && low[i] === want[k];
    if (hit) k++;
    parts.push(hit ? <u>{name[i]}</u> : name[i]);
  }
  return k === want.length ? <>{parts}</> : <>{name}</>;
}

export const Choices = ({ items, q }: { items: Choice[]; q?: string }) => (
  <ul class="results">
    {items.map(x => (
      <li class={x.tall ? 'tall' : undefined}>
        <a href={x.href}>
          {raw(x.icon || fileIcon(x.name.replace(/:.*/, '')))}
          <b>
            <Lit name={x.name} q={q} />
          </b>{' '}
          <span>{x.note}</span>
        </a>
        {x.others && <nav>{raw(x.others)}</nav>}
      </li>
    ))}
  </ul>
);

export const symbolIcon = (kind: string) => icon(/class|struct|shape/.test(kind) ? 'cube' : /function|builtin|macro/.test(kind) ? 'code' : kind === 'bytecode' ? 'bytes' : 'hash');
export const fileChoice =
  (line: number) =>
  ({ path }: { path: string }): Choice => ({ href: urlOf(path, line), name: baseName(path), note: dirName(path).slice(0, -1) });

const TIPS = (sample: string): [text: string, what: string, key?: string][] => [
  [`${sample}:120`, 'abre o arquivo na linha'],
  [`${sample}:120-140`, 'marca um trecho'],
  [`${sample}@`, 'funções e classes do arquivo'],
  [':', 'linha no último arquivo', ':'],
  ['@', 'função no último arquivo', '@'],
  ['v8/src/heap/', 'abre uma pasta'],
];

const Start = ({ list, sample }: { list: string[]; sample: string }) => (
  <>
    {list.length > 0 && (
      <div>
        <h2>Abertos há pouco</h2>
        <Choices items={list.map(path => fileChoice(0)({ path }))} />
      </div>
    )}
    <div>
      <h2>Vá direto</h2>
      <ul class="tips">
        {TIPS(sample).map(([text, what, key]) => (
          <li>
            <button type="button" data-try={text} onClick={() => ask(text)}>
              <b>{text}</b>
              <span>{what}</span>
              {key && <kbd>{key}</kbd>}
            </button>
          </li>
        ))}
      </ul>
      <p>
        Também dá para colar um link do GitHub ou uma linha de erro do compilador. Lendo um arquivo, <kbd>[</kbd> e <kbd>]</kbd> pulam entre funções.
      </p>
    </div>
  </>
);

type Group = [title: string, items: Choice[], q: string];

const Groups = ({ groups, left }: { groups: Group[]; left: number }) => (
  <div>
    {groups.map(([title, items, q]) => (
      <>
        <div class="group">
          <h2>{title}</h2>
          {title === 'Arquivos' && <OrderSwitch />}
        </div>
        <Choices items={items} q={q} />
        {title === 'Arquivos' && left > 0 && (
          <button
            type="button"
            id="more-files"
            onClick={() => {
              results.most += 40;
              runSearch();
            }}
          >
            Mostrar mais {Math.min(40, left)} de {left.toLocaleString('pt-BR')}
          </button>
        )}
      </>
    ))}
  </div>
);

export async function runSearch(keep?: number) {
  searchAbort?.abort();
  const { signal } = (searchAbort = new AbortController());
  const found = () => $('found')!;
  const asked = searchParams(),
    typed = typedFilters(asked.q.trim());
  const p: Asked = { ...asked, q: typed.q, only: typed.only || asked.only, within: typed.within || asked.within },
    q = p.q;
  if (typed.only) showOnly(typed.only);
  markSyntax(asked.q);
  $('s-within')?.setAttribute('placeholder', typed.within ? `in:${typed.within}` : 'Dentro de função…');
  tools.value = null;
  const entitle = (text: string) => {
    $('asked')!.textContent = title.value = text;
  };
  entitle(q || 'Procurar');
  history.replaceState(history.state, '', `/search?${query(asked)}`);
  const link = /(?:\/blob\/[^/]+\/|\+\/[^:]+:(?:v8\/)?)([\w./+-]+)/.exec(q);
  const only = (body: Node, look?: unknown) => {
    found().classList.toggle('peeking', !!look);
    found().replaceChildren(...(look ? [<div>{body}</div>, <div id="peek" />] : [body]));
    $('options')!.hidden = true;
    $('spread')!.replaceChildren();
    $('lines')!.replaceChildren();
    choose(0);
  };
  if (link && !typed.typed) return only(<Choices items={[fileChoice(+(/(?:#L?|;l=)(\d+)/.exec(q)?.[1] || 0))({ path: link[1] })]} />);
  await booted;
  if (signal.aborted) return;
  if (!q)
    return only(
      <Start
        list={recent()
          .filter(x => repo.set.has(x))
          .slice(0, 12)}
        sample={baseName(lastFile() || 'v8/src/heap/heap.cc')}
      />,
    );
  const place = p.re || typed.typed ? null : locator(q),
    paths = place ? await filesNamed(place.name) : [];
  if (signal.aborted) return;
  if (place && paths.length && place.inner !== undefined) {
    const file = await loaded(paths[0]).catch(() => null);
    if (signal.aborted) return;
    if (!place.inner) entitle(`Dentro de ${baseName(paths[0])}`);
    const list = file ? innerChoices(file, place.inner) : [];
    return only(list.length ? <Choices items={list} q={place.inner.split(':').pop()} /> : <p class="lead">Nada com esse nome em {baseName(paths[0])}.</p>, list.length);
  }
  if (place && paths.length) {
    if (!place.line && !place.name) entitle(`Linha de ${baseName(paths[0])}`);
    const { line = 0, end = 0 } = place;
    return only(
      <Choices
        items={paths.map(path => ({
          href: urlOf(path, line) + (end > line ? `-L${end}` : ''),
          name: baseName(path) + (line ? `:${line}${end > line ? `-${end}` : ''}` : ''),
          note: dirName(path).slice(0, -1),
        }))}
      />,
      true,
    );
  }
  const folders = p.re || typed.typed ? [] : foldersNamed(q, q.endsWith('/') ? 12 : 4);
  if (q.endsWith('/') && folders.length) return only(<Choices items={folders} />, true);
  const name = q;
  const all = p.re ? [] : await matchFiles(name),
    part = p.re ? '' : subsystem(name),
    key = essentialsOf(part);
  if (signal.aborted) return;
  if (results.asked !== q) {
    results.asked = q;
    results.most = 8;
  }
  const rest: Family[] = familiesOf(all.filter(path => !key.some(x => x.path === path)));
  if (byName()) rest.sort((a, b) => a.label.localeCompare(b.label));
  const files = rest.slice(0, results.most);
  const [symbols, text] = await Promise.all([
    p.re || /[/.]|-/.test(name) ? [] : getJSON<Def[]>('symbols', { q: name }, signal).catch((): Def[] => []),
    q.length < 2 ? null : getJSON<Found>('search', p, signal).catch((e: Error) => ({ failed: e.message })),
  ]);
  if (signal.aborted || !$('found')) return;
  const failed = text && 'failed' in text ? text.failed : '',
    hit = text && 'total' in text ? text : null;
  const some = symbols.slice(0, 8).map(x => ({ icon: symbolIcon(x.kind), href: urlOf(x.path, x.line), name: x.name, note: `${KINDS[x.kind] || x.kind} em ${baseName(x.path)}` }));
  const groups = (
    [
      [`Essenciais de ${/^[A-Z]/.test(KNOWN_AS[part]) ? KNOWN_AS[part] : baseName(part)}`, key.map(x => ({ href: urlOf(x.path), name: x.name, note: x.what, tall: true })), name],
      ['Símbolos', some, name],
      ['Arquivos', files.map(x => ({ ...fileChoice(0)(x), others: x.files.length > 1 ? extLinks(x.files, x.path) : '' })), name],
      ['Pastas', folders, name],
    ] as Group[]
  ).filter(([, items]) => items.length);
  if (/[/.]|-/.test(name)) groups.sort((a, b) => +(b[0] === 'Arquivos') - +(a[0] === 'Arquivos'));
  found().classList.toggle('peeking', !!groups.length);
  found().replaceChildren(...(groups.length ? [<Groups groups={groups} left={rest.length - files.length} />, <div id="peek" />] : []));
  $('options')!.hidden = !text;
  if (failed) $('status')!.textContent = p.re ? `Regex inválida: ${failed.split('\n').pop()!.replace('error: ', '')}` : 'A busca falhou. O servidor ainda está rodando?';
  else if (hit)
    $('status')!.textContent = hit.total
      ? `${count(hit.total, 'linha', 'linhas')} de código${hit.shown < hit.total ? `, as primeiras ${hit.shown.toLocaleString('pt-BR')} abaixo` : ''}`
      : 'Nenhuma linha de código';
  const hits = (files: HitFile[]) => files.reduce((n, f) => n + f.hits.length, 0);
  results.layers = new Map([...Map.groupBy(hit?.files || [], f => f.layer)].sort((a, b) => hits(b[1]) - hits(a[1])));
  if (hit?.total && groups.length)
    tools.value = (
      <button type="button" id="to-lines" onClick={() => $('options')?.scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth' })}>
        {count(hit.total, 'linha', 'linhas')} de código
        <svg aria-hidden="true" viewBox="0 0 16 16">
          <path d="M8 3v9.5M4 8.8l4 4 4-4" />
        </svg>
      </button>
    );
  drawSpread('');
  choose(keep ?? 0);
}

export function drawSpread(only: string) {
  const layers = [...results.layers].map(([layer, files]) => [layer, files.reduce((n, f) => n + f.hits.length, 0)] as const);
  $('spread')!.replaceChildren(
    ...(layers.length > 1
      ? layers.map(([layer, n]) => (
          <button
            type="button"
            data-layer={layer}
            aria-pressed={layer === only}
            onClick={e => {
              drawSpread(e.currentTarget.getAttribute('aria-pressed') === 'true' ? '' : layer);
              choose(0);
            }}
          >
            {layer} <small>{n}</small>
          </button>
        ))
      : []),
  );
  $('lines')!.replaceChildren(<Hits files={only ? (results.layers.get(only) ?? []) : [...results.layers.values()].flat()} limit={150} layered />);
}

export function choose(i: number) {
  const all = document.querySelectorAll<HTMLAnchorElement>('.results li > a, #lines .hit');
  document.querySelector('.chosen')?.classList.remove('chosen');
  results.chosen = Math.max(0, Math.min(i, all.length - 1));
  const a = all[results.chosen];
  a?.classList.add('chosen');
  if (i) a?.scrollIntoView({ block: 'nearest' });
  if (!a || a.closest('.results')) peek(a);
}

export function listenToSearch() {
  document.addEventListener('pointermove', e => {
    const a = closest(e, '.peeking .results li > a');
    if (a && !a.classList.contains('chosen') && (e.movementX || e.movementY)) choose([...document.querySelectorAll('.results li > a')].indexOf(a));
  });
  $('q').addEventListener('input', () => {
    if (location.pathname !== '/search') {
      remember();
      history.pushState(null, '', '/search');
      results.searching = true;
      drawSearch({});
    }
    runSearch();
  });
  $('q').addEventListener('keydown', async e => {
    if (e.key === 'Escape') {
      $('q').blur();
      if (results.searching) history.back();
    } else if (location.pathname !== '/search') {
      if (e.key === 'Enter' && !$('q').value) visit('/search');
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      choose(results.chosen + (e.key === 'ArrowDown' ? 1 : -1));
    } else if (e.key === 'Enter') {
      document.querySelector<HTMLElement>('.chosen')?.click();
    }
  });
}
