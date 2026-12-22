import { isTestPath, projectOf } from '../project.ts';
import { tiersFor } from '../data/stages.ts';
import { getJSON } from '../model/api.ts';
import { loaded } from '../model/source.ts';
import { Excerpt } from '../reader/Excerpt.tsx';
import { route } from '../router.tsx';
import { markTiers } from '../sidebar/tree.ts';
import { begin, here, repo, stale } from '../state.ts';
import type { Def, Symbol as Found, HitFile, Lineage, Params, SourceFile, Step } from '../types.ts';
import { baseName, urlOf } from '../ui/dom.ts';
import { count, FOREIGN } from '../ui/format.ts';
import { Uses } from './uses.tsx';
import { lessonFor } from '../data/cpp.ts';
import { LessonCard } from '../reader/lesson.tsx';
import { LineageView } from '../ui/lineage.tsx';
import { page, swap } from '../ui/page.ts';

const scopeOf = (d: Def) =>
  d.scope
    .split('::')
    .filter(x => x && !x.startsWith('__anon') && x !== 'v8' && x !== 'internal')
    .join('::');

interface Props {
  name: string;
  found: Found;
  all: boolean;
  steps: [Step, SourceFile | null][];
  shown: [Def, SourceFile | null][];
  others: Def[];
  layers: HitFile[];
  files: number;
  lineage: Lineage | null;
  from: Params;
}

const Lead = ({ name, found, files }: Pick<Props, 'name' | 'found' | 'files'>) => {
  const builtin = !found.defs.length && lessonFor(name);
  if (builtin)
    return (
      <div class="lesson-lead">
        <LessonCard lesson={builtin} />
      </div>
    );
  return (
    <p class="lead">
      {found.trail
        ? `${found.trail.title}. Abaixo, o código de cada etapa por onde ele passa.`
        : found.defs.length
          ? `Definido em ${count(files, 'arquivo', 'arquivos')}.`
          : 'Sem definição no índice, só usos.'}
    </p>
  );
};

const Origin = ({ from }: { from: Params }) =>
  typeof from.path === 'string' && from.path && from.line ? (
    <a class="origin" href={urlOf(from.path, +from.line)} title="Voltar (Esc)">
      ← {baseName(from.path)}:{from.line}
    </a>
  ) : null;

const SymbolPage = ({ name, found, all, steps, shown, others, layers, files, lineage, from }: Props) => (
  <>
    <Origin from={from} />
    <h1 class="quiet">{name}</h1>
    <Lead name={name} found={found} files={files} />
    {steps.length > 0 && <div class="steps">{steps.map(([x, file]) => file && <Excerpt file={file} line={x.line} most={28} title={x.label} note={tiersFor(x.path)[x.label] || x.note} />)}</div>}
    {shown.map(([d, file]) => file && <Excerpt file={file} line={d.line} most={28} end={d.end} title={scopeOf(d) || d.kind} />)}
    {others.length > 0 && (
      <>
        <h2>{steps.length || shown.length ? 'Outras definições' : 'Definições'}</h2>
        <ul class="others">
          {others.map(d => (
            <li>
              <a href={urlOf(d.path, d.line)}>{scopeOf(d) || d.kind}</a>
              {d.decl ? ' declaração' : ''} <span>{d.path}</span>
            </li>
          ))}
        </ul>
      </>
    )}
    {lineage && (
      <section class="lineage-part">
        <h2>Hierarquia</h2>
        <LineageView lineage={lineage} />
      </section>
    )}
    <h2>
      {count(
        layers.reduce((n, f) => n + f.hits.length, 0),
        'uso',
        'usos',
      )}
    </h2>
    <label class="option">
      <input
        type="checkbox"
        id="everywhere"
        checked={all}
        onChange={e => {
          localStorage.everywhere = (e.currentTarget as HTMLInputElement).checked ? '1' : '0';
          route({ top: scrollY });
        }}
      />{' '}
      Incluir testes e outras arquiteturas
    </label>
    <Uses files={layers} />
  </>
);

export async function symbol(name: string, at: Params, top?: number) {
  const visit = begin();
  const family = getJSON<Lineage | null>('family', { name, ...at }).catch(() => null);
  const found = await getJSON<Found>('symbol', { name, ...at }).catch(() => null);
  if (stale(visit)) return;
  if (!found || (!found.defs.length && !found.refs.total))
    return page(
      <>
        <Origin from={at} />
        <h1>{name}</h1>
        <p>Este nome não aparece no código do V8 nem no do Linux.</p>
      </>,
      name,
    );
  const all = localStorage.everywhere === '1';
  const home = found.trail?.steps[0]?.path ?? found.defs[0]?.path;
  if (home) here.value = projectOf(home).name;
  const mine = (x: { arch: string; path: string; test?: boolean }) => all || ((!x.arch || x.arch === projectOf(x.path).mainArch) && !x.test && !isTestPath(x.path));
  const steps = found.trail ? found.trail.steps.filter(x => all || !FOREIGN.test(x.note)) : [];
  const defs = found.defs.filter(mine).filter(d => !steps.some(x => x.path === d.path && x.line === d.line));
  const real = defs.filter(d => !d.decl),
    shown = steps.length ? [] : (real.length ? real : defs).slice(0, 3);
  const others = defs.filter(d => !shown.includes(d)).slice(0, 40);
  const get = (p: string) => loaded(p).catch(() => null);
  const [stepFiles, defFiles, lineage] = await Promise.all([
    Promise.all(steps.map(x => get(x.path))),
    Promise.all(shown.map(d => get(d.path))),
    found.defs.some(d => /^(class|struct)$/.test(d.kind)) ? family : null,
  ]);
  if (stale(visit)) return;
  const layers = [...Map.groupBy(found.refs.files.filter(mine), f => f.layer).values()].flat();
  return swap(() => {
    if (stale(visit)) return;
    page(
      <SymbolPage
        name={name}
        found={found}
        all={all}
        steps={steps.map((x, i) => [x, stepFiles[i]])}
        shown={shown.map((d, i) => [d, defFiles[i]])}
        others={others}
        layers={layers}
        files={new Set(found.defs.filter(mine).map(d => d.path)).size}
        lineage={lineage}
        from={at}
      />,
      name,
      top,
    );
    const code = name.replace(/^(Visit|k)(?=[A-Z])/, '');
    if (repo.entries.v8.some(b => b[0] === code)) markTiers(code);
  });
}
