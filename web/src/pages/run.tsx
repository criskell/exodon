import { bytecodeHelp, DEOPT_KINDS, deoptReason, SECTIONS, TIERS } from '../data/lab.ts';
import { GraphView, lightGraph } from '../lab/Graph.tsx';
import { parseGraph } from '../lab/maglev.ts';
import { hover, showNode } from '../reader/card.tsx';
import { begin } from '../state.ts';
import type { Located, Run, RunSection } from '../types.ts';
import { $, escapeHTML, urlOf } from '../ui/dom.ts';
import { symbolURL } from '../ui/format.ts';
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

type Stop = { title: string; sub: string; kind: '' | 'hot' | 'bad' };

function stops(steps: Step[]): Stop[] {
  const out: Stop[] = [{ title: 'Ignition', sub: 'interpretada', kind: '' }];
  for (const s of steps) {
    if (s.kind === 'up') out.push({ title: TIERS[s.tier].name, sub: `${s.osr ? 'OSR · ' : ''}${ms(s.ms)}`, kind: '' });
    else out.push({ title: 'Desotimizou', sub: `${s.reason} · @${s.offset}`, kind: 'bad' });
  }
  const top = out.findLastIndex(s => s.kind !== 'bad');
  if (top > 0) out[top].kind = 'hot';
  return out;
}

const W = 196,
  H = 58,
  GAP = 64;

function Path({ steps }: { steps: Step[] }) {
  const all = stops(steps),
    width = all.length * W + (all.length - 1) * GAP,
    fell = all.findIndex(s => s.kind === 'bad');
  const fit = (text: string, size: number) => text.slice(0, Math.floor((W - 28) / (size * 0.6)));
  return (
    <div class="lab-path">
      <svg viewBox={`-4 0 ${width + 8} ${H + (fell > 0 ? 56 : 18)}`} style={`width:${width + 8}px;height:${H + (fell > 0 ? 56 : 18)}px`} role="img" aria-label={all.map(s => s.title).join(' → ')}>
        <defs>
          <marker id="px-arrow" class="px-arrow" viewBox="0 0 12 20" refX="12" refY="10" markerWidth="12" markerHeight="20" markerUnits="userSpaceOnUse" orient="auto">
            <path d="M0,0H4V4H8V8H12V12H8V16H4V20H0Z" />
          </marker>
          <marker id="px-back" class="px-arrow back" viewBox="0 0 12 20" refX="12" refY="10" markerWidth="12" markerHeight="20" markerUnits="userSpaceOnUse" orient="auto">
            <path d="M0,0H4V4H8V8H12V12H8V16H4V20H0Z" />
          </marker>
          <pattern id="px-dust" class="px-dust" width="16" height="12" patternUnits="userSpaceOnUse">
            <path d="M0,0h4v4h-4zM8,0h4v4h-4zM4,4h4v4h-4zM12,8h4v4h-4z" />
          </pattern>
        </defs>
        {all.slice(1).map((s, i) => (
          <path class={`px-wire${s.kind === 'bad' ? ' bad' : ''}`} d={`M${i * (W + GAP) + W},${H / 2}H${(i + 1) * (W + GAP) - 2}`} marker-end="url(#px-arrow)" />
        ))}
        {fell > 0 && <path class="px-wire back" d={`M${fell * (W + GAP) + W / 2},${H + 12}V${H + 40}H${W / 2}V${H + 16}`} marker-end="url(#px-back)" />}
        {all.map((s, i) => {
          const x = i * (W + GAP);
          return (
            <g class={`px-node ${s.kind}`}>
              <rect class="px-fall" x={x + 4} y={H} width={W - 8} height="10" fill="url(#px-dust)" />
              <path class="px-body" d={`M${x + 4},0H${x + W - 4}V4H${x + W}V${H - 4}H${x + W - 4}V${H}H${x + 4}V${H - 4}H${x}V4H${x + 4}Z`} />
              <text class="px-title" x={x + 14} y="27">
                {fit(s.title, 20)}
              </text>
              <text class="px-sub" x={x + 14} y="45">
                {fit(s.sub, 13)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function Falls({ steps, run }: { steps: Step[]; run: Run }) {
  return (
    <>
      {steps.flatMap(f =>
        f.kind === 'down'
          ? [
              <p class="lab-fall" title={`Desotimização ${DEOPT_KINDS[f.how] ?? f.how}.`}>
                <strong>Por que desotimizou?</strong> {deoptReason(f.reason) ?? ''} Voltou ao Ignition no bytecode @{f.offset}. <Reason reason={f.reason} run={run} />
              </p>,
            ]
          : [],
      )}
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

type Fn = { title: string; sections: RunSection[]; steps: Step[] };

function functionsOf(run: Run): Fn[] {
  const groups = Map.groupBy(
    run.sections.filter(s => s.kind !== 'output'),
    s => s.title,
  );
  const level = (f: Fn) => f.steps.filter(s => s.kind === 'up').length;
  return [...groups].map(([title, sections]) => ({ title, sections, steps: story(sections) })).sort((a, b) => +!a.title - +!b.title || level(b) - level(a));
}

const anchor = (fn: Fn) => `fn-${fn.title || 'script'}`;

const summary = (fn: Fn) => {
  const all = stops(fn.steps),
    top = all.findLast(s => s.kind !== 'bad')!;
  return `${all.length > 1 ? `chegou ao ${top.title}` : 'só interpretada'}${all.some(s => s.kind === 'bad') ? ' · desotimizou' : ''}`;
};

function jump(e: MouseEvent) {
  document.getElementById((e.currentTarget as HTMLElement).dataset.to!)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function Index({ fns }: { fns: Fn[] }) {
  return (
    <nav class="lab-index" aria-label="Funções">
      <p>Índice</p>
      <ol>
        {fns.map(fn => (
          <li>
            <button type="button" data-to={anchor(fn)} onClick={jump}>
              <strong>{fn.title || 'Script'}</strong>
              <span class={fn.steps.some(s => s.kind === 'down') ? 'fell' : ''}>{summary(fn)}</span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

function Rail({ fns }: { fns: Fn[] }) {
  return (
    <nav class="lab-rail" id="lab-rail" aria-label="Pular para uma função">
      <ul>
        {fns.map(fn => (
          <li>
            <button type="button" data-to={anchor(fn)} aria-label={fn.title || 'Script'} onClick={jump}>
              <span>{fn.title || 'Script'}</span>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

let watching: IntersectionObserver | undefined;

function watch() {
  watching?.disconnect();
  const seen = new Map<string, boolean>();
  watching = new IntersectionObserver(
    entries => {
      for (const e of entries) seen.set(e.target.id, e.isIntersecting);
      const on = [...document.querySelectorAll<HTMLElement>('.lab-fn')].find(el => seen.get(el.id))?.id;
      const rail = $('lab-rail');
      if (!rail) return;
      rail.classList.toggle('show', !!on || scrollY > 400);
      for (const a of rail.querySelectorAll<HTMLElement>('button')) a.classList.toggle('on', a.dataset.to === on);
    },
    { rootMargin: '-120px 0px -45% 0px' },
  );
  for (const el of document.querySelectorAll('.lab-fn')) watching.observe(el);
}

function FnPart({ fn, run }: { fn: Fn; run: Run }) {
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

function repaint() {
  const area = $('lab-code');
  if (!area) return;
  const code = area.value,
    lines = code.split('\n').length;
  $('lab-lines')!.textContent = Array.from({ length: lines }, (_, i) => i + 1).join('\n');
  $('lab-paint')!.innerHTML = `${code.split('\n').map(highlight).join('\n')}\n`;
}

async function execute() {
  const code = $('lab-code')?.value ?? '',
    out = $('lab-out');
  if (!out) return;
  localStorage.lab = code;
  asking?.abort();
  const { signal } = (asking = new AbortController());
  $('lab')!.setAttribute('aria-busy', 'true');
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
  $('lab')!.removeAttribute('aria-busy');
  $('lab-run')!.textContent = 'Executar';
  if (typeof answer === 'string') {
    last = null;
    $('lab-print')!.replaceChildren(<span class="fail">{answer}</span>);
    $('lab-time')!.textContent = '';
    out.replaceChildren();
    return;
  }
  last = answer;
  const printed = answer.sections
    .filter(s => s.kind === 'output')
    .map(s => s.text)
    .join('')
    .trimEnd();
  $('lab-print')!.textContent = printed || '(nada impresso)';
  $('lab-time')!.textContent = answer.timeout ? 'parou em 10 s' : `${answer.ms.toLocaleString('pt-BR')} ms${answer.truncated ? ' · saída cortada' : ''}`;
  const fns = functionsOf(answer);
  out.replaceChildren(
    <>
      {fns.length > 1 && <Index fns={fns} />}
      {fns.length > 1 && <Rail fns={fns} />}
      {fns.map(fn => (
        <FnPart fn={fn} run={answer} />
      ))}
    </>,
  );
  watch();
}

function onKey(e: KeyboardEvent) {
  const area = e.currentTarget as HTMLTextAreaElement;
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    execute();
  } else if (e.key === 'Tab' && !e.shiftKey) {
    e.preventDefault();
    area.setRangeText('  ', area.selectionStart, area.selectionEnd, 'end');
    repaint();
  }
}

function pick(id: string) {
  const example = EXAMPLES.find(x => x.id === id);
  if (!example) return;
  $('lab-code')!.value = example.code;
  for (const b of document.querySelectorAll<HTMLElement>('#lab-example [data-example]')) b.setAttribute('aria-pressed', String(b.dataset.example === id));
  repaint();
  execute();
}

const Lab = () => (
  <div class="lab" id="lab">
    <div class="lab-hero">
      <p class="lab-kicker">d8 · Ignition · Sparkplug · Maglev · TurboFan</p>
      <h1>Laboratório</h1>
      <p>Escreva JavaScript, rode no d8 deste V8 e veja cada função subir de nível, ser otimizada e, às vezes, cair de volta.</p>
    </div>
    <section class="lab-box lab-editor">
      <div class="lab-bar" id="lab-example" role="group" aria-label="Exemplos">
        {EXAMPLES.map(x => (
          <button type="button" data-example={x.id} aria-pressed={String(localStorage.lab === x.code || (!localStorage.lab && x === EXAMPLES[0]))} onClick={() => pick(x.id)}>
            {x.label}
          </button>
        ))}
        <button type="button" id="lab-run" class="primary" onClick={execute}>
          Executar
        </button>
        <kbd>Ctrl ↵</kbd>
      </div>
      <div class="lab-code">
        <pre id="lab-lines" aria-hidden="true" />
        <div class="lab-text">
          <pre id="lab-paint" aria-hidden="true" />
          <textarea id="lab-code" spellcheck={false} aria-label="Código JavaScript" onKeyDown={onKey} onInput={repaint}>
            {localStorage.lab || EXAMPLES[0].code}
          </textarea>
        </div>
      </div>
      <div class="lab-output">
        <span>Saída</span>
        <pre id="lab-print" />
        <span id="lab-time" />
      </div>
    </section>
    <div id="lab-out" />
  </div>
);

export function lab(top?: number) {
  begin();
  page(<Lab />, 'Laboratório', top, '<a href="/">v8</a><s>/</s>d8');
  repaint();
  execute();
}
