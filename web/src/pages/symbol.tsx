import { TIERS } from '../data/stages.ts';
import { getJSON } from '../model/api.ts';
import { loaded } from '../model/source.ts';
import { Excerpt } from '../reader/Excerpt.tsx';
import { route } from '../router.tsx';
import { markTiers } from '../sidebar/tree.ts';
import { begin, repo, stale } from '../state.ts';
import type { Def, Symbol as Found, HitFile, Lineage, Params, SourceFile, Step } from '../types.ts';
import { urlOf } from '../ui/dom.ts';
import { count, FOREIGN } from '../ui/format.ts';
import { Hits } from '../ui/hits.tsx';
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
}

const Lead = ({ found, files }: Pick<Props, 'found' | 'files'>) => (
  <p class="lead">
    {found.trail
      ? `${found.trail.title}. Abaixo, o código de cada etapa por onde ele passa.`
      : found.defs.length
        ? `Definido em ${count(files, 'arquivo', 'arquivos')}.`
        : 'Sem definição no índice, só usos.'}
  </p>
);

const SymbolPage = ({ name, found, all, steps, shown, others, layers, files, lineage }: Props) => (
  <>
    <h1 class="quiet">{name}</h1>
    <Lead found={found} files={files} />
    {steps.length > 0 && <div class="steps">{steps.map(([x, file]) => file && <Excerpt file={file} line={x.line} most={28} title={x.label} note={TIERS[x.label] || x.note} />)}</div>}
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
    <Hits files={layers} limit={300} layered />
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
        <h1>{name}</h1>
        <p>Este nome não aparece no código do V8.</p>
      </>,
      name,
    );
  const all = localStorage.everywhere === '1';
  const mine = (x: { arch: string; path: string; test?: boolean }) => all || ((!x.arch || x.arch === 'x64') && !x.test && !x.path.startsWith('test/'));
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
      />,
      name,
      top,
    );
    const code = name.replace(/^(Visit|k)(?=[A-Z])/, '');
    if (repo.bytecodes.some(b => b[0] === code)) markTiers(code);
  });
}
