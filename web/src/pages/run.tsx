import { bytecodeHelp, DEOPT_KINDS, deoptReason, SECTIONS, TIER_REASONS, TIERS } from '../data/lab.ts';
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

const DUMPS = [
  ['bytecode', 'Bytecode'],
  ['maglev', 'Grafo Maglev'],
  ['code', 'Máquina Maglev'],
  ['turbofan', 'Máquina TurboFan'],
] as const;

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

function Line({ step, first, run }: { step: Step; first: boolean; run: Run }) {
  if (step.kind === 'up') {
    const name = TIERS[step.tier].name,
      why = TIER_REASONS[step.reason];
    return (
      <li class="up">
        <p>
          {first ? 'Ficou quente e foi otimizada' : 'Otimizada'} pelo <b title={TIERS[step.tier].what}>{name}</b>
          {step.osr && (
            <>
              {' '}
              <abbr title={SECTIONS.osr}>no meio do laço (OSR)</abbr>
            </>
          )}{' '}
          em {ms(step.ms)}.
        </p>
        {first && why && <small>{why}</small>}
      </li>
    );
  }
  const text = deoptReason(step.reason);
  return (
    <li class="down">
      <p>
        <b>Desotimizou{step.tier ? ` do ${TIERS[step.tier].name}` : ''}:</b> {text ?? step.reason} Voltou ao <span title={TIERS.ignition.what}>Ignition</span> no ponto {step.offset} do bytecode.
      </p>
      <small>
        <span title={SECTIONS.deopt}>Desotimização {DEOPT_KINDS[step.how] ?? step.how}.</span> Motivo no V8: <Reason reason={step.reason} run={run} />
      </small>
    </li>
  );
}

function Track({ steps }: { steps: Step[] }) {
  const took = new Map<TierKey, number>([['ignition', 0]]);
  for (const s of steps) if (s.kind === 'up') took.set(s.tier, (took.get(s.tier) ?? 0) + s.ms);
  const fell = new Set(steps.flatMap(s => (s.kind === 'down' && s.tier ? [s.tier] : [])));
  return (
    <ol class="lab-track">
      {ORDER.map(key => (
        <li class={`${took.has(key) ? 'on' : ''}${fell.has(key) ? ' fell' : ''}`} data-tier={key} title={TIERS[key].what}>
          <b>{TIERS[key].name}</b>
          <span>{key === 'ignition' ? 'interpretada' : took.has(key) ? ms(took.get(key)!) : '—'}</span>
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
    .map(line => {
      const m = OP.exec(line);
      if (!m) return `<span class="lab-x">${escapeHTML(line)}</span>`;
      const [, offset, op, wide, rest] = m,
        at = run.names[op];
      const name = at ? nameLink(op, at, 'lab-op') : `<a data-name="${op}" class="lab-op" href="${symbolURL(op)}">${op}</a>`;
      return `<span class="lab-row"><i>${offset.padStart(4)}</i>  ${name}${escapeHTML(wide)}${linkNames(rest, run)}</span>`;
    })
    .join('');
}

const dumpHTML = (kind: string, text: string, run: Run) =>
  kind === 'bytecode'
    ? bytecodeHTML(text, run)
    : text
        .split('\n')
        .map(line => `<span class="lab-row">${linkNames(line, run)}</span>`)
        .join('');

function Dumps({ sections, run }: { sections: RunSection[]; run: Run }) {
  const shown = DUMPS.filter(([kind]) => sections.some(s => s.kind === kind));
  if (!shown.length) return null;
  return (
    <div class="lab-dumps">
      <div class="lab-tabs" role="tablist">
        {shown.map(([kind, label]) => (
          <button type="button" role="tab" aria-selected="false" data-dump={kind}>
            {label}
          </button>
        ))}
      </div>
      {shown.map(([kind]) => (
        <div class={`lab-dump k-${kind}`} role="tabpanel" data-dump={kind} hidden>
          <p class="lab-why">{SECTIONS[kind]}</p>
          {kind === 'bytecode' && (
            <button type="button" class="lab-details" aria-pressed="false">
              mostrar detalhes
            </button>
          )}
          <pre
            html={dumpHTML(
              kind,
              sections
                .filter(s => s.kind === kind)
                .map(s => s.text)
                .join('\n'),
              run,
            )}
          />
        </div>
      ))}
    </div>
  );
}

function Fn({ title, sections, run }: { title: string; sections: RunSection[]; run: Run }) {
  const steps = story(sections),
    firstUp = steps.findIndex(s => s.kind === 'up');
  return (
    <section class="lab-fn" data-fn={title}>
      <h3>{title ? <code>{title}</code> : 'Script (fora de funções)'}</h3>
      {!title && <p class="lab-why">{SECTIONS.top}</p>}
      <Track steps={steps} />
      <ol class="lab-story">
        <li class="start">
          <p>
            Começou no <b title={TIERS.ignition.what}>Ignition</b> (interpretada).
          </p>
        </li>
        {steps.map((step, i) => (
          <Line step={step} first={i === firstUp} run={run} />
        ))}
        {!steps.length && (
          <li class="calm">
            <p>Não ficou quente o bastante para ser otimizada.</p>
          </li>
        )}
      </ol>
      <Dumps sections={sections} run={run} />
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
      <p class="lab-status">
        {run.timeout ? 'Passou de 10 s e foi encerrado.' : `Rodou em ${run.ms.toLocaleString('pt-BR')} ms.`}
        {run.truncated && ' A saída foi cortada.'}
      </p>
      {printed && (
        <section class="lab-print" aria-label="Saída do print">
          <pre>{printed}</pre>
        </section>
      )}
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

function openDump(fn: HTMLElement, kind: string) {
  for (const tab of fn.querySelectorAll<HTMLElement>('.lab-tabs [data-dump]')) {
    const on = tab.dataset.dump === kind && tab.getAttribute('aria-selected') !== 'true';
    tab.setAttribute('aria-selected', String(on));
    fn.querySelector<HTMLElement>(`.lab-dump[data-dump="${tab.dataset.dump}"]`)!.hidden = !on;
  }
}

export function listenToLab() {
  $('page').addEventListener('pointerover', e => {
    const a = (e.target as Element).closest?.<HTMLAnchorElement>('.lab-dump pre a[data-name]');
    if (!a) return;
    const name = a.dataset.name!,
      run = last,
      op = a.classList.contains('lab-op');
    if (!run || (!op && !run.roles?.[name]?.length)) return;
    const key = `role:${name}:${a.getBoundingClientRect().top}`;
    hover(key, () => showNode(<NodeCard name={name} run={run} op={op} />, key, a.getBoundingClientRect(), 'roled'));
  });
  $('page').addEventListener('pointerout', e => {
    if ((e.target as Element).closest?.('.lab-dump pre a[data-name]')) hover('');
  });
  $('page').addEventListener('click', e => {
    const t = e.target as Element,
      tab = t.closest?.<HTMLElement>('.lab-tabs [data-dump]');
    if (tab) return openDump(tab.closest<HTMLElement>('.lab-fn')!, tab.dataset.dump!);
    const more = t.closest?.<HTMLElement>('.lab-details');
    if (more) {
      const on = more.getAttribute('aria-pressed') !== 'true';
      more.setAttribute('aria-pressed', String(on));
      more.textContent = on ? 'esconder detalhes' : 'mostrar detalhes';
      more.closest('.lab-dump')!.classList.toggle('detailed', on);
    }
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
  $('lab-run')!.replaceChildren('Executar', <kbd>Ctrl</kbd>, <kbd>Enter</kbd>);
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

function pick(e: Event) {
  const chosen = EXAMPLES.find(x => x.id === (e.currentTarget as HTMLSelectElement).value);
  if (!chosen) return;
  $('lab-code')!.value = chosen.code;
  execute();
}

const Lab = () => (
  <div class="lab">
    <header class="lab-top">
      <h1>Laboratório</h1>
      <p>Rode JavaScript no d8 deste V8 e veja cada função subir de nível: interpretada, compilada, otimizada, e quando o V8 desiste de uma otimização.</p>
    </header>
    <div class="lab-editor">
      <div class="lab-bar">
        <select id="lab-example" aria-label="Exemplos" onChange={pick}>
          <option value="" selected disabled>
            Exemplos
          </option>
          {EXAMPLES.map(x => (
            <option value={x.id}>{x.label}</option>
          ))}
        </select>
        <button type="button" id="lab-run" onClick={execute}>
          Executar<kbd>Ctrl</kbd>
          <kbd>Enter</kbd>
        </button>
      </div>
      <textarea id="lab-code" spellcheck={false} aria-label="Código JavaScript" onKeyDown={onKey}>
        {localStorage.lab || EXAMPLES[0].code}
      </textarea>
    </div>
    <div id="lab-out" />
  </div>
);

export function lab(top?: number) {
  begin();
  page(<Lab />, 'Laboratório', top);
  execute();
}
