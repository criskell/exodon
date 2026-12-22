import { getJSON } from '../model/api.ts';
import { go } from '../router.tsx';
import { view } from '../state.ts';
import type { Lineage, Named, Refs, Use } from '../types.ts';
import { $, baseName, dirName } from '../ui/dom.ts';
import { FileIcon } from '../ui/icons.tsx';
import { LineageView } from '../ui/lineage.tsx';
import { repaintMarks } from './code.ts';
import { columnOf } from './follow.ts';

export const refsOf = (at: Named, from: string) => getJSON<Refs | null>('refs', { name: at.name, qual: at.qual, path: from, line: at.line, ...columnOf(at) }).catch(() => null);

const same = (a: Use | null, b: Use) => !!a && a.path === b.path && a.line === b.line;

function Snippet({ use, name }: { use: Use; name: string }) {
  const m = new RegExp(`\\b${name.replace(/\W/g, '\\$&')}\\b`).exec(use.text);
  if (!m) return <code>{use.text}</code>;
  return (
    <code>
      {use.text.slice(0, m.index)}
      <b>{name}</b>
      {use.text.slice(m.index + name.length)}
    </code>
  );
}

function Group({ path, uses, name, def }: { path: string; uses: Use[]; name: string; def: Use | null }) {
  return (
    <div class="refs-file">
      <a class="refs-path" href={`/${path}`} data-path={path} data-line="0" title={path}>
        <FileIcon path={path} />
        <span>{dirName(path).slice(0, -1)}</span>
        <strong>{baseName(path)}</strong>
        <em>{uses.length}</em>
      </a>
      {uses.map(u => (
        <a class="refs-use" href={`/${path}#L${u.line}`} data-path={path} data-line={u.line} data-col={u.col} data-how={u.how}>
          <span class="refs-line">{u.line}</span>
          <span class="refs-body">
            <span class="refs-within">{same(def, u) ? 'definição' : u.within || 'fora de função'}</span>
            <span class="refs-code">
              {u.how === 'write' && (
                <i class="refs-write" title="escreve">
                  ←
                </i>
              )}
              <Snippet use={u} name={name} />
            </span>
          </span>
        </a>
      ))}
    </div>
  );
}

function Section({ title, uses, name, def, cls = '' }: { title: string; uses: Use[]; name: string; def: Use | null; cls?: string }) {
  const files = new Map<string, Use[]>();
  for (const u of uses) {
    const list = files.get(u.path);
    if (list) list.push(u);
    else files.set(u.path, [u]);
  }
  return (
    <section class={`refs-part ${cls}`}>
      <h3>
        {title}
        <span>{uses.length}</span>
      </h3>
      {[...files].map(([path, list]) => (
        <Group path={path} uses={list} name={name} def={def} />
      ))}
    </section>
  );
}

export const Head = ({ label, name }: { label: string; name: string }) => (
  <header class="refs-head">
    <div>
      <small>{label}</small>
      <code>{name}</code>
    </div>
    <button type="button" class="refs-close" title="Fechar (Esc)" aria-label="Fechar referências">
      <svg aria-hidden="true" viewBox="0 0 16 16">
        <path d="M4 4l8 8M12 4l-8 8" />
      </svg>
    </button>
  </header>
);

const HOW = [
  ['', 'Todos'],
  ['write', 'Escritas'],
  ['read', 'Leituras'],
  ['call', 'Chamadas'],
] as const;

function Filters({ uses }: { uses: Use[] }) {
  if (!uses.some(u => u.how)) return null;
  const count = (how: string) => (how ? uses.filter(u => u.how === how).length : uses.length);
  return (
    <nav class="refs-how" aria-label="Filtrar usos">
      {HOW.filter(([how]) => !how || how !== 'call' || count(how)).map(([how, label]) => (
        <button type="button" data-how={how} aria-pressed={how ? 'false' : 'true'} disabled={!!how && !count(how)}>
          {label}
          <span>{count(how)}</span>
        </button>
      ))}
    </nav>
  );
}

function showOnly(host: HTMLElement, how: string) {
  for (const b of host.querySelectorAll<HTMLElement>('.refs-how button')) b.setAttribute('aria-pressed', String(b.dataset.how === how));
  for (const part of host.querySelectorAll<HTMLElement>('.refs-part:not(.refs-overrides)')) {
    let shown = 0;
    for (const file of part.querySelectorAll<HTMLElement>('.refs-file')) {
      let here = 0;
      for (const use of file.querySelectorAll<HTMLElement>('.refs-use')) {
        use.hidden = !!how && use.dataset.how !== how;
        if (!use.hidden) here++;
      }
      file.hidden = !here;
      file.querySelector('.refs-path em')!.textContent = String(here);
      shown += here;
    }
    part.querySelector('h3 span')!.textContent = String(shown);
  }
}

function Panel({ name, refs }: { name: string; refs: Refs | null }) {
  const calls = refs?.uses ?? [];
  return (
    <>
      <Head label="Referências" name={name} />
      <div class="refs-list">
        {!refs ? (
          <p class="refs-none">O índice exato não conhece este nome.</p>
        ) : (
          <>
            <Filters uses={calls} />
            {refs.overrides.length ? <Section title="Sobrescrito em" uses={refs.overrides} name={name} def={null} cls="refs-overrides" /> : null}
            <Section title={calls.some(u => u.how && u.how !== 'call') ? 'Usado em' : 'Chamado em'} uses={calls} name={name} def={refs.def} />
            {refs.total > calls.length ? (
              <p class="refs-more">
                Mostrando {calls.length.toLocaleString('pt-BR')} de {refs.total.toLocaleString('pt-BR')} usos.
              </p>
            ) : null}
          </>
        )}
      </div>
    </>
  );
}

let asked = 0;

const SIDES = ['refs', 'calls', 'log'] as const;

export const refsOpen = () => SIDES.some(id => !$(id).hidden);

export function closeRefs() {
  asked++;
  for (const id of SIDES) $(id).hidden = true;
  $('file').classList.remove('referring', 'wide');
}

export function openSide(which: (typeof SIDES)[number]) {
  asked++;
  for (const id of SIDES) $(id).hidden = id !== which;
  $('file').classList.add('referring');
  $('file').classList.remove('wide');
}

async function openPanel<T>(asking: Promise<T> | T, draw: (data: T) => Node) {
  openSide('refs');
  const n = asked,
    host = $('refs');
  host.setAttribute('aria-busy', 'true');
  const data = await asking;
  if (n !== asked) return;
  host.removeAttribute('aria-busy');
  host.replaceChildren(draw(data));
  host.querySelector('.refs-list')!.scrollTop = 0;
}

export const openRefs = (at: Named, from: string, known?: Refs | null) => openPanel(known !== undefined ? known : refsOf(at, from), refs => <Panel name={at.name} refs={refs} />);

export const lineageOf = (at: Named, from: string) => getJSON<Lineage | null>('family', { name: at.name, qual: at.qual, path: from, line: at.line, ...columnOf(at) }).catch(() => null);

export const openLineage = (at: Named, from: string, known?: Lineage | null) =>
  openPanel(known !== undefined ? known : lineageOf(at, from), lineage => (
    <>
      <Head label="Hierarquia" name={lineage?.class.name ?? at.name} />
      <div class="refs-list">{lineage ? <LineageView lineage={lineage} /> : <p class="refs-none">Não achei a classe {at.name}.</p>}</div>
    </>
  ));

export function listenToRefs() {
  $('refs').addEventListener('click', e => {
    const how = (e.target as Element).closest<HTMLElement>('.refs-how button');
    if (how) return showOnly($('refs'), how.dataset.how ?? '');
    const t = e.target as Element;
    if (t.closest('.refs-close')) return closeRefs();
    const a = t.closest<HTMLAnchorElement>('a[data-path]');
    if (t.closest('summary') && !t.closest('a')) return;
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
    e.preventDefault();
    $('refs').querySelector('.on')?.classList.remove('on');
    a.classList.add('on');
    const line = +a.dataset.line!;
    const name = $('refs').querySelector('.refs-head code')?.textContent ?? '';
    go(a.dataset.path!, line, a.dataset.col ? { col: +a.dataset.col } : {}).then(() => {
      if (!line || !view.file) return;
      view.word = name;
      repaintMarks();
    });
  });
}
