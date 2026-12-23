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
import type { Choice, Def, Family, Hits as Found, HitFile } from '../types.ts';
import { $, baseName, closest, dirName, urlOf } from '../ui/dom.ts';
import { count } from '../ui/format.ts';
import { Hits } from '../ui/hits.tsx';
import { extLinks } from '../ui/names.tsx';
import { OrderSwitch } from '../ui/order.tsx';
import { calm, motion, page } from '../ui/page.ts';
import { pathInLink } from '../project.ts';
import { filesNamed, foldersNamed, innerChoices, lastFile, locator } from './locator.ts';
import { peek } from './peek.ts';
import { Choices, fileChoice, KINDS, symbolIcon } from './choices.tsx';
import { markSyntax, showOnly, typedFilters } from './filters.ts';
import { type Asked, SearchPage, searchParams } from './SearchForm.tsx';
import { Start } from './Start.tsx';

export let searchAbort: AbortController | undefined;
export const results = { searching: false, chosen: 0, asked: '', most: 8, layers: new Map<string, HitFile[]>() };
export function drawSearch(p: Record<string, string>) {
  begin();
  page(<SearchPage onChange={() => runSearch()} />, 'Procurar');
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
  const linked = pathInLink(q);
  const only = (body: Node, look?: unknown) => {
    found().classList.toggle('peeking', !!look);
    found().replaceChildren(...(look ? [<div>{body}</div>, <div id="peek" />] : [body]));
    $('options')!.hidden = true;
    $('spread')!.replaceChildren();
    $('lines')!.replaceChildren();
    choose(0);
  };
  if (linked && !typed.typed) return only(<Choices items={[fileChoice(+(/(?:#L?|;l=)(\d+)/.exec(q)?.[1] || 0))({ path: linked })]} />);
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
