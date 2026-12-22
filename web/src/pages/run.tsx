import { bytecodeHelp, DEOPT_KINDS, deoptReason, SECTIONS, TIER_REASONS, TIERS } from '../data/lab.ts';
import { GraphView, lightGraph } from '../lab/Graph.tsx';
import { parseGraph } from '../lab/maglev.ts';
import { hover, showNode } from '../reader/card.tsx';
import { begin } from '../state.ts';
import type { Located, Run, RunSection } from '../types.ts';
import { $, escapeHTML, urlOf } from '../ui/dom.ts';
import { symbolURL } from '../ui/format.ts';
import { tools } from '../reader/Header.tsx';
import { page } from '../ui/page.ts';
import { highlight } from '../lab/js.ts';

const EXAMPLES = [
  {
    id: 'hot',
    label: 'Função quente',
    code: `function add(a, b) { return a + b; }
for (let i = 0; i < 2000000; i++) add(i, 1);
print(add("a", 1));
`,
  },
  {
    id: 'type',
    label: 'Desotimização por tipo',
    code: `function withTax(price) {
  return price * 1.1;
}
for (let i = 0; i < 300000; i++) withTax(i);
print(withTax(100));
print(withTax("100"));
`,
  },
  {
    id: 'shape',
    label: 'Formato de objeto',
    code: `function area(p) {
  return p.x * p.y;
}
for (let i = 0; i < 100000; i++) area({ x: i, y: 2 });
print(area({ y: 2, x: 3 }));
`,
  },
  {
    id: 'osr',
    label: 'Laço longo (OSR)',
    code: `function count(n) {
  let sum = 0;
  for (let i = 0; i < n; i++) sum += i % 7;
  return sum;
}
print(count(10000000));
`,
  },
];

type TierKey = keyof typeof TIERS;

const ORDER: TierKey[] = ['ignition', 'sparkplug', 'maglev', 'turbofan'];

let asking: AbortController | undefined,
  last: Run | null = null;

const tierOf = (s: string): TierKey | null => (/TURBOFAN/.test(s) ? 'turbofan' : /MAGLEV/.test(s) ? 'maglev' : /SPARKPLUG/.test(s) ? 'sparkplug' : null);

const ms = (n: number) => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} ms`;

type Step = { kind: 'up'; tier: TierKey; ms: number; osr: boolean; reason: string } | { kind: 'down'; tier: TierKey | null; how: string; reason: string; offset: string };

function story(sections: RunSection[]) {
  const steps: Step[] = [],
    marked = new Map<TierKey, string>();
  for (const s of sections) {
    if (s.kind !== 'tier' && s.kind !== 'deopt') continue;
    for (const line of s.text.split('\n')) {
      const marking = /^\[marking .* for optimization to (\w+).*reason: ([^\]]+)\]/.exec(line);
      const done = /^\[completed compiling .*\(target (\w+)\)( OSR)? - took ([\d., ]+) ms\]/.exec(line);
      const bailout = /^\[bailout \(kind: ([^,]+), reason: ([^)]+)\).*?<Code (\w+)>.*?bytecode offset (\d+)/.exec(line);
      if (marking) {
        const tier = tierOf(marking[1]);
        if (tier) marked.set(tier, marking[2].trim());
      } else if (done) {
        const tier = tierOf(done[1]);
        if (tier) steps.push({ kind: 'up', tier, osr: !!done[2], ms: done[3].split(',').reduce((n, x) => n + +x, 0), reason: marked.get(tier) ?? '' });
      } else if (bailout) steps.push({ kind: 'down', how: bailout[1], reason: bailout[2], tier: tierOf(bailout[3]), offset: bailout[4] });
    }
  }
  return steps;
}

function Reason({ reason, run }: { reason: string; run: Run }) {
  const at = run.reasons[reason];
  return at ? (
    <a class="lab-reason" href={urlOf(at.path, at.line)} title={`${at.path}:${at.line}`}>
      {reason}
    </a>
  ) : (
    <code class="lab-reason">{reason}</code>
  );
}

const reachedOf = (steps: Step[]) => {
  const reached = new Set<TierKey>(['ignition']);
  for (const s of steps) if (s.kind === 'up') reached.add(s.tier);
  return ORDER.filter(key => reached.has(key));
};

function Track({ steps }: { steps: Step[] }) {
  const ups = new Map(steps.flatMap(s => (s.kind === 'up' ? [[s.tier, s] as const] : [])));
  const firstUp = steps.find(s => s.kind === 'up');
  return (
    <ol class="lab-track">
      {reachedOf(steps).map(key => {
        const up = ups.get(key);
        return (
          <li data-tier={key}>
            <abbr title={up && up === firstUp ? `${TIERS[key].what} ${TIER_REASONS[up.reason] ?? ''}` : TIERS[key].what}>{TIERS[key].name}</abbr>
            {up && <span>{ms(up.ms)}</span>}
            {up?.osr && <abbr title={SECTIONS.osr}>OSR</abbr>}
          </li>
        );
      })}
    </ol>
  );
}

function Falls({ steps, run }: { steps: Step[]; run: Run }) {
  const falls = steps.flatMap(s => (s.kind === 'down' ? [s] : []));
  return (
    <>
      {falls.map(f => (
        <p class="lab-fall">
          <b title={`${SECTIONS.deopt} Desotimização ${DEOPT_KINDS[f.how] ?? f.how}.`}>Desotimizou{f.tier ? ` do ${TIERS[f.tier].name}` : ''}</b> no bytecode @{f.offset}. {deoptReason(f.reason) ?? ''}{' '}
          <Reason reason={f.reason} run={run} />
        </p>
      ))}
    </>
  );
}

const nameLink = (name: string, at: Located, cls = '') =>
  `<a data-name="${name}"${cls ? ` class="${cls}"` : ''} href="${at.path === 'src/interpreter/bytecodes.h' ? symbolURL(name) : urlOf(at.path, at.line)}">${name}</a>`;

const linkNames = (text: string, run: Run) => escapeHTML(text).replace(/\b[A-Z][A-Za-z0-9_]*\b/g, w => (run.names[w] ? nameLink(w, run.names[w]) : w));

const OP = /^\s*(?:\d+ [SE]> )?\s*0x[0-9a-f]+ @\s*(\d+) : (?:[0-9a-f]{2} )*\s*([A-Z]\w*)((?:\.\w+)*)(.*)$/;

function bytecodeHTML(text: string, run: Run) {
  return text
    .split('\n')
    .flatMap(line => {
      const m = OP.exec(line);
      if (!m) return [];
      const [, offset, op, wide, rest] = m,
        at = run.names[op];
      const name = at ? nameLink(op, at, 'lab-op') : `<a data-name="${op}" class="lab-op" href="${symbolURL(op)}">${op}</a>`;
      return [`<span class="lab-row"><i>${offset.padStart(4)}</i>${name}${escapeHTML(wide)}${linkNames(rest.replace(/,?\s*(?:EmbeddedFeedback|FBV)\[[^\]]*\]/g, ''), run)}</span>`];
    })
    .join('');
}

const codeHTML = (text: string, run: Run) =>
  text
    .split('\n')
    .map(line => `<span class="lab-row">${linkNames(line, run)}</span>`)
    .join('');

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
          Passe o mouse num nó: as entradas acendem em azul, quem usa o resultado fica contornado. <span class="warn">@N</span> marca onde o código verifica uma aposta e pode desotimizar.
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

type Fn = { title: string; sections: RunSection[]; steps: Step[]; line: number };

const fnLine = (code: string, title: string) => {
  if (!title) return 0;
  const name = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const at = code.search(new RegExp(`function\\s*\\*?\\s*${name}\\b|\\b${name}\\s*[=:]\\s*(?:async\\s*)?(?:function|\\()`));
  return at < 0 ? 0 : code.slice(0, at).split('\n').length;
};

function functionsOf(run: Run, code: string): Fn[] {
  const groups = Map.groupBy(
    run.sections.filter(s => s.kind !== 'output'),
    s => s.title,
  );
  return [...groups].map(([title, sections]) => ({ title, sections, steps: story(sections), line: fnLine(code, title) })).sort((a, b) => +!a.title - +!b.title || a.line - b.line);
}

const level = (fn: Fn) => ORDER.indexOf(reachedOf(fn.steps).at(-1)!);
const fell = (fn: Fn) => fn.steps.some(s => s.kind === 'down');
const fnName = (fn: Fn) => fn.title || 'Script';

function Detail({ fn, run }: { fn: Fn; run: Run }) {
  const has = (kind: string) => fn.sections.some(s => s.kind === (kind === 'graph' ? 'maglev' : kind) && (kind !== 'graph' || parseGraph(s.text)));
  const views = VIEWS.filter(([kind]) => has(kind)),
    open = views[0]?.[0] ?? '';
  return (
    <section class="lab-fn" data-fn={fn.title}>
      <div class="lab-fn-head">
        <h2>{fn.title ? <code>{fn.title}</code> : <abbr title={SECTIONS.top}>Script</abbr>}</h2>
        <Track steps={fn.steps} />
        {views.length > 0 && (
          <div class="order lab-views" role="group" aria-label="Visões">
            {views.map(([kind, label]) => (
              <button type="button" data-view={kind} aria-pressed={String(kind === open)}>
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      <Falls steps={fn.steps} run={run} />
      {!fn.steps.length && <p class="lab-calm">Não ficou quente o bastante para ser otimizada: rodou só no Ignition.</p>}
      {views.map(([kind]) => (
        <div class="lab-view" data-view={kind} hidden={kind !== open}>
          <View kind={kind} sections={fn.sections} run={run} />
        </div>
      ))}
    </section>
  );
}

let fns: Fn[] = [],
  chosen: string | null = null;

function choose(title: string) {
  const fn = fns.find(f => f.title === title);
  if (!fn || !last) return;
  chosen = title;
  for (const row of document.querySelectorAll<HTMLElement>('#lab-fns [data-fn]')) row.classList.toggle('on', row.dataset.fn === title);
  $('lab-out')!.replaceChildren(<Detail fn={fn} run={last} />);
}

const Side = ({ run }: { run: Run }) => {
  const printed = run.sections
    .filter(s => s.kind === 'output')
    .map(s => s.text)
    .join('');
  return (
    <>
      <p class="lab-side-head">Funções</p>
      <ul id="lab-fns">
        {fns.map(fn => (
          <li>
            <button type="button" class={`${fn.title === chosen ? 'on' : ''}${fell(fn) ? ' fell' : ''}`} data-fn={fn.title} onClick={() => choose(fn.title)}>
              <span>{fnName(fn)}</span>
              <em
                style={`width:${8 + level(fn) * 9}px`}
                title={reachedOf(fn.steps)
                  .map(k => TIERS[k].name)
                  .join(' → ')}
              />
            </button>
          </li>
        ))}
      </ul>
      <p class="lab-side-head">
        Saída
        <span>{run.timeout ? 'parou em 10 s' : `${run.ms.toLocaleString('pt-BR')} ms`}</span>
      </p>
      <pre class="lab-print">{printed || ' '}</pre>
      {run.truncated && <p class="lab-calm">A saída foi cortada.</p>}
    </>
  );
};

const ROLE = { ignition: 'Ignition', maglev: 'Maglev', turbofan: 'TurboFan', codegen: 'Codegen' } as const;

const NodeCard = ({ name, run, op }: { name: string; run: Run; op: boolean }) => {
  const def = run.names[name],
    roles = run.roles?.[name] ?? [],
    help = op ? bytecodeHelp(name) : undefined;
  return (
    <div class="roles">
      <p class="roles-head">
        <code>{name}</code>
        <span>{op ? 'instrução de bytecode' : roles.length ? 'nó do Maglev' : ''}</span>
      </p>
      {help && <p class="roles-help">{help}</p>}
      {(def || roles.length > 0) && (
        <p class="roles-links">
          {def && (
            <a href={urlOf(def.path, def.line)} title={`${def.path}:${def.line}`}>
              Definição
            </a>
          )}
          {roles.map(r => (
            <a class={`role-${r.role}`} href={urlOf(r.path, r.line)} title={`${r.path}:${r.line}`}>
              {ROLE[r.role]}
            </a>
          ))}
        </p>
      )}
    </div>
  );
};

function openView(tab: HTMLElement) {
  const fn = tab.closest<HTMLElement>('.lab-fn')!;
  for (const t of fn.querySelectorAll<HTMLElement>('.lab-views [data-view]')) {
    const shown = t === tab;
    t.setAttribute('aria-pressed', String(shown));
    fn.querySelector<HTMLElement>(`.lab-view[data-view="${t.dataset.view}"]`)!.hidden = !shown;
  }
}

const NAMED = '.lab-dump a[data-name], .lab-graph a[data-name]';

export function listenToLab() {
  $('page').addEventListener('pointerover', e => {
    const target = e.target as Element;
    lightGraph(target.closest?.<HTMLElement>('.lab-graph .gn') ?? null);
    const a = target.closest?.<HTMLAnchorElement>(NAMED);
    if (!a) return;
    const name = a.dataset.name!,
      run = last,
      op = a.classList.contains('lab-op');
    if (!run || (!op && !run.roles?.[name]?.length)) return;
    const key = `role:${name}:${a.getBoundingClientRect().top}`;
    hover(key, () => showNode(<NodeCard name={name} run={run} op={op} />, key, a.getBoundingClientRect(), 'roled'));
  });
  $('page').addEventListener('pointerout', e => {
    if ((e.target as Element).closest?.(NAMED)) hover('');
  });
  $('page').addEventListener('click', e => {
    const tab = (e.target as Element).closest?.<HTMLElement>('.lab-views [data-view]');
    if (tab) openView(tab);
  });
}

function notes(code: string) {
  const at = new Map(fns.filter(f => f.line).map(f => [f.line, f]));
  return code
    .split('\n')
    .map((text, i) => {
      const fn = at.get(i + 1),
        tiers = fn && reachedOf(fn.steps);
      const note = fn && tiers!.length > 1 ? `<span class="lab-note${fell(fn) ? ' fell' : ''}">${tiers!.map(k => TIERS[k].name).join(' → ')}${fell(fn) ? ' · desotimizou' : ''}</span>` : '';
      return highlight(text) + note;
    })
    .join('\n');
}

function repaint() {
  const area = $('lab-code');
  if (!area) return;
  const code = area.value,
    lines = code.split('\n').length;
  $('lab-lines')!.textContent = Array.from({ length: lines }, (_, i) => i + 1).join('\n');
  $('lab-paint')!.innerHTML = `${notes(code)}\n`;
  area.style.height = `${lines * 24}px`;
}

async function execute() {
  const code = $('lab-code')?.value ?? '',
    out = $('lab-out');
  if (!out) return;
  localStorage.lab = code;
  asking?.abort();
  const { signal } = (asking = new AbortController());
  $('lab')!.setAttribute('aria-busy', 'true');
  const answer = await fetch('/api/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }), signal })
    .then(async r =>
      r.ok
        ? (r.json() as Promise<Run>)
        : r.status === 404
          ? 'Não há um d8 compilado neste V8. Compile com o gn e o ninja em out/ e tente de novo.'
          : r.status === 400
            ? 'O código passa de 200 KB.'
            : `O servidor respondeu ${r.status}.`,
    )
    .catch((e: Error) => (e.name === 'AbortError' ? null : 'Não consegui falar com o servidor.'));
  if (signal.aborted || answer === null || !$('lab-out')) return;
  $('lab')!.removeAttribute('aria-busy');
  if (typeof answer === 'string') {
    last = null;
    fns = [];
    $('lab-side')!.replaceChildren();
    out.replaceChildren(<p class="lab-calm fail">{answer}</p>);
    return repaint();
  }
  last = answer;
  fns = functionsOf(answer, code);
  const best = [...fns].sort((a, b) => level(b) - level(a) || +fell(b) - +fell(a))[0];
  chosen = fns.some(f => f.title === chosen) ? chosen : (best?.title ?? null);
  $('lab-side')!.replaceChildren(<Side run={answer} />);
  repaint();
  if (chosen !== null) choose(chosen);
  else out.replaceChildren();
}

function onKey(e: KeyboardEvent) {
  const area = e.currentTarget as HTMLTextAreaElement;
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    execute();
  } else if (e.key === 'Tab' && !e.shiftKey) {
    e.preventDefault();
    area.setRangeText('  ', area.selectionStart, area.selectionEnd, 'end');
    edited();
  }
}

function edited() {
  fns = fns.map(f => ({ ...f, line: 0 }));
  repaint();
}

function pick(id: string) {
  const chosenExample = EXAMPLES.find(x => x.id === id);
  if (!chosenExample) return;
  $('lab-code')!.value = chosenExample.code;
  for (const b of document.querySelectorAll<HTMLElement>('#lab-example [data-example]')) b.setAttribute('aria-pressed', String(b.dataset.example === id));
  chosen = null;
  edited();
  execute();
}

const Tools = () => (
  <>
    <div class="order" id="lab-example" role="group" aria-label="Exemplos">
      {EXAMPLES.map(x => (
        <button type="button" data-example={x.id} aria-pressed={String(localStorage.lab === x.code)} onClick={() => pick(x.id)}>
          {x.label}
        </button>
      ))}
    </div>
    <button type="button" id="lab-run" title="Executar (Ctrl+Enter)" onClick={execute}>
      Executar
    </button>
  </>
);

const Lab = () => (
  <div class="lab" id="lab">
    <div class="lab-main">
      <div class="lab-code">
        <pre id="lab-lines" aria-hidden="true" />
        <div class="lab-text">
          <pre id="lab-paint" aria-hidden="true" />
          <textarea id="lab-code" spellcheck={false} aria-label="Código JavaScript" onKeyDown={onKey} onInput={edited}>
            {localStorage.lab || EXAMPLES[0].code}
          </textarea>
        </div>
      </div>
      <div id="lab-out" />
    </div>
    <aside id="lab-side" />
  </div>
);

export function lab(top?: number) {
  begin();
  page(<Lab />, 'Laboratório', top, '<a href="/">v8</a><s>/</s>d8');
  tools.value = <Tools />;
  repaint();
  execute();
}
