import { EXAMPLES } from '../lab/examples.ts';
import { FnPart } from '../lab/FnPart.tsx';
import { lightGraph } from '../lab/Graph.tsx';
import { highlight } from '../lab/js.ts';
import { NodeCard } from '../lab/NodeCard.tsx';
import { functionsOf } from '../lab/story.ts';
import { Toc, watch } from '../lab/Toc.tsx';
import { hover, showNode } from '../reader/card.tsx';
import { begin } from '../state.ts';
import type { Run } from '../types.ts';
import { $ } from '../ui/dom.ts';
import { page } from '../ui/page.ts';

let asking: AbortController | undefined,
  last: Run | null = null;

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
    $('lab-toc')!.replaceChildren();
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
  $('lab-toc')!.replaceChildren(<Toc fns={fns} />);
  out.replaceChildren(
    <>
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
    <nav class="lab-side" aria-label="Índice">
      <p>Índice</p>
      <ol id="lab-toc" />
    </nav>
    <div class="lab-main">
      <div class="lab-hero" id="lab-top">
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
  </div>
);

export function lab(top?: number) {
  begin();
  page(<Lab />, 'Laboratório', top, '<a href="/">v8</a><s>/</s>d8');
  repaint();
  execute();
}
