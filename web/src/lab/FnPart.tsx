import { SECTIONS } from '../data/lab.ts';
import type { Run, RunSection } from '../types.ts';
import { bytecodeHTML, codeHTML } from './dumps.ts';
import { GraphView } from './Graph.tsx';
import { parseGraph } from './maglev.ts';
import { Falls, Path } from './Path.tsx';
import { anchor, type Fn } from './story.ts';

const VIEWS = [
  ['graph', 'Grafo do Maglev'],
  ['bytecode', 'Bytecode'],
  ['code', 'Máquina (Maglev)'],
  ['turbofan', 'Máquina (TurboFan)'],
] as const;

function View({ kind, sections, run }: { kind: string; sections: RunSection[]; run: Run }) {
  if (kind === 'graph') {
    const graphs = sections.filter(s => s.kind === 'maglev').flatMap(s => parseGraph(s.text) ?? []);
    return (
      <>
        <p class="lab-why">
          Passe o mouse num nó: as entradas dele acendem em azul e quem usa o resultado acende em branco. Os nós com <span class="warn">@N</span> verificam uma aposta de tipo e, se ela falhar, voltam
          ao bytecode N.
        </p>
        {graphs.map((g, i) => (
          <>
            {graphs.length > 1 && <h4 class="lab-again">{i + 1}ª compilação</h4>}
            <GraphView graph={g} run={run} />
          </>
        ))}
      </>
    );
  }
  const text = sections
    .filter(s => s.kind === kind)
    .map(s => s.text)
    .join('\n');
  return (
    <>
      <p class="lab-why">{SECTIONS[kind]}</p>
      <pre class="lab-dump" html={kind === 'bytecode' ? bytecodeHTML(text, run) : codeHTML(text, run)} />
    </>
  );
}

export function FnPart({ fn, run }: { fn: Fn; run: Run }) {
  const has = (kind: string) => fn.sections.some(s => s.kind === (kind === 'graph' ? 'maglev' : kind) && (kind !== 'graph' || parseGraph(s.text)));
  const views = VIEWS.filter(([kind]) => has(kind)),
    open = views[0]?.[0] ?? '';
  const ups = fn.steps.filter(s => s.kind === 'up').length,
    downs = fn.steps.length - ups;
  return (
    <section class="lab-fn" id={anchor(fn)} data-fn={fn.title}>
      <h2>{fn.title ? <code>{fn.title}</code> : 'Script'}</h2>
      <p class="lab-where">
        {!fn.title && `${SECTIONS.top} `}
        {ups ? `Otimizada ${ups === 1 ? 'uma vez' : `${ups} vezes`}` : 'Não ficou quente o bastante para ser otimizada'}
        {downs ? `, desotimizada ${downs === 1 ? 'uma vez' : `${downs} vezes`}.` : '.'}
      </p>
      <Path steps={fn.steps} />
      <Falls steps={fn.steps} run={run} />
      {views.length > 0 && (
        <div class="lab-box">
          <div class="lab-bar lab-views" role="group" aria-label="Visões">
            {views.map(([kind, label]) => (
              <button type="button" data-view={kind} aria-pressed={String(kind === open)}>
                {label}
              </button>
            ))}
          </div>
          {views.map(([kind]) => (
            <div class="lab-view" data-view={kind} hidden={kind !== open}>
              <View kind={kind} sections={fn.sections} run={run} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
