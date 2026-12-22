import { hover, showNode } from '../reader/card.tsx';
import { begin } from '../state.ts';
import type { Located, Run, RunSection } from '../types.ts';
import { $, escapeHTML, urlOf } from '../ui/dom.ts';
import { symbolURL } from '../ui/format.ts';
import { page } from '../ui/page.ts';

const SAMPLE = `function add(a, b) { return a + b; }
for (let i = 0; i < 2000000; i++) add(i, 1);
print(add("a", 1));
`;

const SHOWN: Record<string, [label: string, open: boolean]> = {
  bytecode: ['Bytecode do Ignition', true],
  maglev: ['Grafo do Maglev', false],
  code: ['Código de máquina do Maglev', false],
  turbofan: ['Código do TurboFan', false],
};

const TIERS = [
  ['Ignition', 'ignition'],
  ['Maglev', 'maglev'],
  ['TurboFan', 'turbofan'],
] as const;

let asking: AbortController | undefined,
  last: Run | null = null;

const ROLE = { ignition: 'Ignition', maglev: 'Maglev', turbofan: 'TurboFan', codegen: 'Codegen' } as const;

const Roles = ({ name, run }: { name: string; run: Run }) => {
  const def = run.names[name],
    roles = run.roles?.[name] ?? [];
  return (
    <div class="roles">
      <p class="roles-head">
        <code>{name}</code>
        <span>{roles.some(r => r.role !== 'codegen') ? 'bytecode' : 'nó do Maglev'}</span>
      </p>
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
    </div>
  );
};

export function listenToLab() {
  $('page').addEventListener('pointerover', e => {
    const a = (e.target as Element).closest?.<HTMLAnchorElement>('.lab-code pre a[data-name]');
    if (!a) return;
    const name = a.dataset.name!,
      run = last;
    if (!run?.roles?.[name]?.length) return;
    const key = `role:${name}:${a.getBoundingClientRect().top}`;
    hover(key, () => showNode(<Roles name={name} run={run} />, key, a.getBoundingClientRect(), 'roled'));
  });
  $('page').addEventListener('pointerout', e => {
    if ((e.target as Element).closest?.('.lab-code pre a[data-name]')) hover('');
  });
}

const nameLink = (name: string, at: Located) =>
  `<a data-name="${name}" href="${at.path === 'src/interpreter/bytecodes.h' ? symbolURL(name) : urlOf(at.path, at.line)}" title="${escapeHTML(at.path)}">${name}</a>`;

const HEADER = /^(\[generated|Bytecode length|Parameter count|Register count|Frame size|Constant pool|Handler Table|Source Position|Compiling|-----)/;

function linked(text: string, run: Run) {
  return text
    .split('\n')
    .map(line => (HEADER.test(line) ? escapeHTML(line) : escapeHTML(line).replace(/\b[A-Z][A-Za-z0-9_]*\b/g, w => (run.names[w] ? nameLink(w, run.names[w]) : w))))
    .join('\n');
}

function reasonLink(reason: string, run: Run) {
  const at = run.reasons[reason];
  return at ? (
    <a class="reason" href={urlOf(at.path, at.line)} title={at.path}>
      {reason}
    </a>
  ) : (
    <span class="reason">{reason}</span>
  );
}

const target = (s: string) => (/TURBOFAN/.test(s) ? 'TurboFan' : /MAGLEV/.test(s) ? 'Maglev' : /SPARKPLUG/.test(s) ? 'Sparkplug' : s);

function TierLine({ line, run }: { line: string; run: Run }) {
  const marking = /^\[marking .* for optimization to (\w+).*reason: ([^\]]+)\]/.exec(line);
  if (marking)
    return (
      <li>
        <b>Marcada para o {target(marking[1])}</b>
        {reasonLink(marking[2].trim(), run)}
      </li>
    );
  const compiling = /^\[compiling method .*\(target (\w+)\)( OSR)?/.exec(line);
  if (compiling)
    return (
      <li>
        <b>Compilando com o {target(compiling[1])}</b>
        {compiling[2] && <span>no meio de um laço (OSR)</span>}
      </li>
    );
  const done = /^\[completed compiling .*\(target (\w+)\)( OSR)? - took ([\d., ]+) ms\]/.exec(line);
  if (done) {
    const ms = done[3].split(',').reduce((n, x) => n + +x, 0);
    return (
      <li class="done">
        <b>Pronto no {target(done[1])}</b>
        <span>{ms.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} ms</span>
      </li>
    );
  }
  return (
    <li>
      <span>{line}</span>
    </li>
  );
}

function Deopt({ line, run }: { line: string; run: Run }) {
  const m = /^\[bailout \(kind: ([^,]+), reason: ([^)]+)\).*?<Code (\w+)>.*?bytecode offset (\d+)/.exec(line);
  if (!m)
    return (
      <li class="deopt">
        <span>{line}</span>
      </li>
    );
  return (
    <li class="deopt">
      <b>Desotimizou do {target(m[3])}</b>
      {reasonLink(m[2], run)}
      <span>
        {m[1]}, volta ao bytecode no offset {m[4]}
      </span>
    </li>
  );
}

function Section({ s, run, top }: { s: RunSection; run: Run; top: boolean }) {
  if (s.kind === 'tier')
    return (
      <ul class="lab-events">
        {s.text
          .split('\n')
          .filter(Boolean)
          .map(l => (
            <TierLine line={l} run={run} />
          ))}
      </ul>
    );
  if (s.kind === 'deopt')
    return (
      <ul class="lab-events">
        {s.text
          .split('\n')
          .filter(Boolean)
          .map(l => (
            <Deopt line={l} run={run} />
          ))}
      </ul>
    );
  const [label, open] = SHOWN[s.kind] ?? [s.kind, false];
  return (
    <details class={`lab-code k-${s.kind}`} open={open && !top}>
      <summary>
        <span>{label}</span>
        <small>{s.text.split('\n').length} linhas</small>
      </summary>
      <pre html={linked(s.text, run)} />
    </details>
  );
}

function reached(sections: RunSection[]) {
  const all = sections.map(s => `${s.kind} ${s.text}`).join('\n');
  return {
    ignition: sections.some(s => s.kind === 'bytecode'),
    maglev: sections.some(s => s.kind === 'maglev') || /completed compiling .*target MAGLEV/.test(all),
    turbofan: sections.some(s => s.kind === 'turbofan') || /completed compiling .*target TURBOFAN/.test(all),
    deopts: sections.filter(s => s.kind === 'deopt').reduce((n, s) => n + s.text.split('\n').filter(Boolean).length, 0),
  };
}

function Fn({ title, sections, run }: { title: string; sections: RunSection[]; run: Run }) {
  const got = reached(sections);
  return (
    <section class="lab-fn">
      <header>
        <h3>{title ? <code>{title}</code> : 'Código de topo'}</h3>
        <ol class="lab-track">
          {TIERS.map(([label, key]) => (
            <li class={got[key] ? 'on' : ''}>{label}</li>
          ))}
          {got.deopts > 0 && <li class="back">{got.deopts === 1 ? '1 desotimização' : `${got.deopts} desotimizações`}</li>}
        </ol>
      </header>
      {sections.map(s => (
        <Section s={s} run={run} top={!title} />
      ))}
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
        <section class="lab-print">
          <h3>Saída</h3>
          <pre>{printed}</pre>
        </section>
      )}
      {order.map(t => (
        <Fn title={t} sections={fns.get(t)!} run={run} />
      ))}
    </>
  );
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

const Lab = () => (
  <>
    <h1>Laboratório</h1>
    <p class="lead">
      Escreva JavaScript e rode no d8 deste V8. Cada função aparece com o bytecode do Ignition, a passagem pelo Maglev e pelo TurboFan e as desotimizações, com cada nome levando ao código que o
      implementa.
    </p>
    <div class="lab">
      <div class="lab-editor">
        <div class="lab-bar">
          <span>JavaScript</span>
          <button type="button" id="lab-run" onClick={execute}>
            Executar<kbd>Ctrl</kbd>
            <kbd>Enter</kbd>
          </button>
        </div>
        <textarea id="lab-code" spellcheck={false} aria-label="Código JavaScript" onKeyDown={onKey}>
          {localStorage.lab || SAMPLE}
        </textarea>
      </div>
      <div id="lab-out" />
    </div>
  </>
);

export function lab(top?: number) {
  begin();
  page(<Lab />, 'Laboratório', top);
  execute();
}
