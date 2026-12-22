import { bytecodeHelp, DEOPT_KINDS, deoptReason, SECTIONS, TIER_REASONS, TIERS } from '../data/lab.ts';
import { GraphView, lightGraph } from '../lab/Graph.tsx';
import { parseGraph } from '../lab/maglev.ts';
import { hover, showNode } from '../reader/card.tsx';
import { begin } from '../state.ts';
import type { Located, Run, RunSection } from '../types.ts';
import { $, escapeHTML, urlOf } from '../ui/dom.ts';
import { symbolURL } from '../ui/format.ts';
import { page } from '../ui/page.ts';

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

function Step({ step, first, run }: { step: Step; first: boolean; run: Run }) {
  if (step.kind === 'up') {
    const name = TIERS[step.tier].name,
      osr = step.osr && (
        <>
          {' '}
          <abbr title={SECTIONS.osr}>no meio do laço (OSR)</abbr>
        </>
      );
    return (
      <li class="up" data-tier={step.tier}>
        {first ? (
          <>
            Ficou <abbr title={TIER_REASONS[step.reason] ?? step.reason}>quente</abbr> e foi otimizada pelo <b title={TIERS[step.tier].what}>{name}</b>
          </>
        ) : (
          <>
            Otimizada de novo pelo <b title={TIERS[step.tier].what}>{name}</b>
          </>
        )}
        {osr} em {ms(step.ms)}.
      </li>
    );
  }
  return (
    <li class="down">
      <b class="warn" title={`${SECTIONS.deopt} Desotimização ${DEOPT_KINDS[step.how] ?? step.how}.`}>
        Desotimizou
      </b>
      {step.tier ? ` do ${TIERS[step.tier].name}. ` : '. '}
      {deoptReason(step.reason) ?? step.reason} Voltou ao bytecode no ponto {step.offset}.
      <span class="lab-cite">
        Motivo no V8: <Reason reason={step.reason} run={run} />
      </span>
    </li>
  );
}

function Track({ steps }: { steps: Step[] }) {
  const reached = new Set<TierKey>(['ignition']);
  for (const s of steps) if (s.kind === 'up') reached.add(s.tier);
  const fell = new Set(steps.flatMap(s => (s.kind === 'down' && s.tier ? [s.tier] : [])));
  const shown = ORDER.filter(key => reached.has(key)),
    top = shown[shown.length - 1];
  return (
    <ol class="lab-track">
      {shown.map(key => (
        <li class={key === top ? 'top' : ''} data-tier={key} title={TIERS[key].what}>
          {TIERS[key].name}
          {fell.has(key) && (
            <span class="warn" title="Desotimizou deste nível">
              ↩
            </span>
          )}
        </li>
      ))}
    </ol>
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

function Fn({ title, sections, run }: { title: string; sections: RunSection[]; run: Run }) {
  const steps = story(sections),
    firstUp = steps.findIndex(s => s.kind === 'up');
  const has = (kind: string) => sections.some(s => s.kind === (kind === 'graph' ? 'maglev' : kind) && (kind !== 'graph' || parseGraph(s.text)));
  const views = VIEWS.filter(([kind]) => has(kind));
  const open = views.some(([k]) => k === 'graph') ? 'graph' : '';
  return (
    <section class="lab-fn" data-fn={title}>
      <div class="lab-fn-head">
        <h3>{title ? <code>{title}</code> : 'Script'}</h3>
        {!title && <span title={SECTIONS.top}>código fora de funções</span>}
        <Track steps={steps} />
      </div>
      <ul class="lab-story">
        <li class="start">
          Começou no <b title={TIERS.ignition.what}>Ignition</b>, interpretada.
        </li>
        {steps.map((step, i) => (
          <Step step={step} first={i === firstUp} run={run} />
        ))}
        {!steps.length && <li class="calm">Não ficou quente o bastante para ser otimizada.</li>}
      </ul>
      {views.length > 0 && (
        <>
          <div class="order lab-views" role="group" aria-label="Visões">
            {views.map(([kind, label]) => (
              <button type="button" data-view={kind} aria-pressed={String(kind === open)}>
                {label}
              </button>
            ))}
          </div>
          {views.map(([kind]) => (
            <div class="lab-view" data-view={kind} hidden={kind !== open}>
              <View kind={kind} sections={sections} run={run} />
            </div>
          ))}
        </>
      )}
    </section>
  );
}

function Result({ run }: { run: Run }) {
  const printed = run.sections
    .filter(s => s.kind === 'output')
    .map(s => s.text)
    .join('');
  const fns = Map.groupBy(
    run.sections.filter(s => s.kind !== 'output'),
    s => s.title,
  );
  const order = [...fns.keys()].sort((a, b) => +!a - +!b);
  return (
    <>
      <h2 class="part lab-head">
        <span>Saída</span>
        <span class="lab-status">
          {run.timeout ? 'Passou de 10 s e foi encerrado.' : `Rodou em ${run.ms.toLocaleString('pt-BR')} ms.`}
          {run.truncated && ' A saída foi cortada.'}
        </span>
      </h2>
      <div class="lab-print">
        <pre>{printed || ' '}</pre>
      </div>
      {order.length > 0 && <h2 class="part">Funções</h2>}
      {order.map(t => (
        <Fn title={t} sections={fns.get(t)!} run={run} />
      ))}
    </>
  );
}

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
  const fn = tab.closest<HTMLElement>('.lab-fn')!,
    on = tab.getAttribute('aria-pressed') !== 'true';
  for (const t of fn.querySelectorAll<HTMLElement>('.lab-views [data-view]')) {
    const shown = on && t === tab;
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

async function execute() {
  const code = $('lab-code')?.value ?? '',
    out = $('lab-out');
  if (!out) return;
  localStorage.lab = code;
  asking?.abort();
  const { signal } = (asking = new AbortController());
  out.setAttribute('aria-busy', 'true');
  $('lab-run')!.textContent = 'Executando…';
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
  out.removeAttribute('aria-busy');
  $('lab-run')!.replaceChildren('Executar', <kbd>Ctrl ↵</kbd>);
  last = typeof answer === 'string' ? null : answer;
  out.replaceChildren(typeof answer === 'string' ? <p class="lab-status fail">{answer}</p> : <Result run={answer} />);
}

function onKey(e: KeyboardEvent) {
  const area = e.currentTarget as HTMLTextAreaElement;
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    execute();
  } else if (e.key === 'Tab' && !e.shiftKey) {
    e.preventDefault();
    area.setRangeText('  ', area.selectionStart, area.selectionEnd, 'end');
  }
}

function pick(id: string) {
  const chosen = EXAMPLES.find(x => x.id === id);
  if (!chosen) return;
  const area = $('lab-code')!;
  area.value = chosen.code;
  number(area);
  for (const b of document.querySelectorAll<HTMLElement>('#lab-example [data-example]')) b.setAttribute('aria-pressed', String(b.dataset.example === id));
  execute();
}

function number(area: HTMLTextAreaElement) {
  const lines = area.value.split('\n').length;
  $('lab-lines')!.textContent = Array.from({ length: lines }, (_, i) => i + 1).join('\n');
  area.style.height = '0';
  area.style.height = `${Math.max(area.scrollHeight, 110)}px`;
}

const Lab = () => (
  <div class="lab">
    <h1>Laboratório</h1>
    <p class="lead">Rode JavaScript no d8 deste V8 e veja por quais níveis cada função passa: onde o V8 interpreta, onde otimiza e quando desiste da otimização.</p>
    <div class="lab-editor">
      <div class="lab-bar">
        <div class="order" id="lab-example" role="group" aria-label="Exemplos">
          {EXAMPLES.map(x => (
            <button type="button" data-example={x.id} aria-pressed="false" onClick={() => pick(x.id)}>
              {x.label}
            </button>
          ))}
        </div>
        <button type="button" id="lab-run" onClick={execute}>
          Executar<kbd>Ctrl ↵</kbd>
        </button>
      </div>
      <div class="lab-text">
        <pre id="lab-lines" aria-hidden="true" />
        <textarea id="lab-code" spellcheck={false} aria-label="Código JavaScript" onKeyDown={onKey} onInput={e => number(e.currentTarget as HTMLTextAreaElement)}>
          {localStorage.lab || EXAMPLES[0].code}
        </textarea>
      </div>
    </div>
    <div id="lab-out" />
  </div>
);

export function lab(top?: number) {
  begin();
  page(<Lab />, 'Laboratório', top);
  number($('lab-code')!);
  execute();
}
