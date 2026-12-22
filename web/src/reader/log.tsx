import { commitURL } from '../project.ts';
import { getJSON } from '../model/api.ts';
import { go } from '../router.tsx';
import { view } from '../state.ts';
import type { Change } from '../types.ts';
import { $, escapeHTML, urlOf } from '../ui/dom.ts';
import { closeRefs, Head, openSide } from './refs.tsx';

const PAGE = 100;
const RELATIVE = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' });
const DAY = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' });
const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 31536000],
  ['month', 2592000],
  ['week', 604800],
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
];

export function ago(time: number) {
  const s = time - Date.now() / 1000;
  for (const [unit, size] of STEPS) if (Math.abs(s) >= size) return RELATIVE.format(Math.round(s / size), unit);
  return 'agora';
}

interface State {
  path: string;
  changes: Change[];
  done: boolean;
  loading: boolean;
  chosen: string;
}

let state: State | null = null,
  asked = 0;

const KEYWORDS = new Set(
  'alignas alignof auto bool break case catch char class const constexpr consteval constinit continue decltype default delete do double else enum explicit extern false final float for friend goto if inline int long mutable namespace new noexcept nullptr operator override private protected public return short signed sizeof static static_assert static_cast struct switch template this throw true try typedef typename union unsigned using virtual void volatile while macro builtin transitioning extends implicit javascript label otherwise typeswitch let'.split(
    ' ',
  ),
);

function tint(line: string) {
  let out = '',
    i = 0;
  const push = (text: string, cls?: string) => {
    out += cls ? `<i class="${cls}">${escapeHTML(text)}</i>` : escapeHTML(text);
  };
  while (i < line.length) {
    const rest = line.slice(i);
    let m: RegExpExecArray | null;
    if (rest.startsWith('//')) {
      push(rest, 't3');
      break;
    }
    if ((m = /^\/\*.*?(\*\/|$)/.exec(rest))) {
      push(m[0], 't3');
      i += m[0].length;
      continue;
    }
    if ((m = /^"(?:[^"\\]|\\.)*"?|^'(?:[^'\\]|\\.)*'?/.exec(rest))) {
      push(m[0], 't2');
      i += m[0].length;
      continue;
    }
    if ((m = /^#\s*\w+/.exec(rest)) && !line.slice(0, i).trim()) {
      push(m[0], 't5');
      i += m[0].length;
      continue;
    }
    if ((m = /^\d[\w.']*/.exec(rest))) {
      push(m[0], 't4');
      i += m[0].length;
      continue;
    }
    if ((m = /^[A-Za-z_]\w*/.exec(rest))) {
      const w = m[0];
      push(w, KEYWORDS.has(w) ? 't1' : /^k[A-Z]/.test(w) ? 't9' : /^[A-Z][A-Z0-9_]{2,}$/.test(w) ? 't8' : /^\s*\(/.test(rest.slice(w.length)) ? 't7' : /^[A-Z]/.test(w) ? 't6' : undefined);
      i += w.length;
      continue;
    }
    push(line[i]);
    i++;
  }
  return out;
}

function diffHTML(text: string) {
  let html = '',
    a = 0,
    b = 0,
    started = false;
  for (const line of text.split('\n')) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(line);
    if (hunk) {
      a = +hunk[1];
      b = +hunk[2];
      started = true;
      html += `<div class="diff-hunk"><span></span><span></span><code>${escapeHTML(hunk[3].trim() || '…')}</code></div>`;
      continue;
    }
    if (!started || line.startsWith('\\')) continue;
    const sign = line[0],
      body = tint(line.slice(1));
    if (sign === '+') html += `<a class="diff-line add" data-line="${b}"><span></span><span>${b++}</span><code>${body}</code></a>`;
    else if (sign === '-') html += `<a class="diff-line del" data-line="${b}"><span>${a++}</span><span></span><code>${body}</code></a>`;
    else if (sign === ' ' || line === '') html += `<a class="diff-line" data-line="${b}"><span>${a++}</span><span>${b++}</span><code>${body}</code></a>`;
  }
  return html || '<p class="refs-none">Este commit não muda o conteúdo do arquivo.</p>';
}

function Row({ c, most }: { c: Change; most: number }) {
  const scale = (n: number) => `${Math.max(n ? 2 : 0, Math.round((n / most) * 48))}px`;
  return (
    <a class={`log-row${state?.chosen === c.hash ? ' on' : ''}`} href={c.review || commitURL(c.hash, c.path)} data-hash={c.hash}>
      <span class="log-top">
        <time title={DAY.format(c.time * 1000)}>{ago(c.time)}</time>
        <span class="log-size">
          <ins>+{c.added}</ins>
          <del>−{c.removed}</del>
          <i style={`width:${scale(c.added)}`} class="add" />
          <i style={`width:${scale(c.removed)}`} class="del" />
        </span>
      </span>
      <span class="log-sum">{c.summary}</span>
      <span class="log-by">
        {c.author}
        {c.path !== state?.path && <em> · como {c.path.split('/').pop()}</em>}
      </span>
    </a>
  );
}

function drawList() {
  const s = state,
    list = $('log').querySelector<HTMLElement>('.log-list');
  if (!s || !list) return;
  const most = Math.max(1, ...s.changes.map(c => Math.max(c.added, c.removed)));
  list.replaceChildren(
    <>
      {s.changes.map(c => (
        <Row c={c} most={most} />
      ))}
      {s.loading && <p class="calls-note calls-wait">Carregando…</p>}
      {s.done && !s.changes.length && <p class="refs-none">Nenhum commit encontrado para este arquivo.</p>}
    </>,
  );
}

async function more() {
  const s = state;
  if (!s || s.loading || s.done) return;
  s.loading = true;
  const n = asked,
    scroll = $('log').querySelector<HTMLElement>('.log-list')?.scrollTop ?? 0;
  drawList();
  const page = await getJSON<Change[]>('log', { path: s.path, skip: s.changes.length }).catch(() => null);
  if (n !== asked || state !== s) return;
  s.loading = false;
  if (!page) s.done = true;
  else {
    s.changes.push(...page);
    s.done = page.length < PAGE;
  }
  drawList();
  const list = $('log').querySelector<HTMLElement>('.log-list');
  if (list) list.scrollTop = scroll;
}

async function showDiff(c: Change) {
  const s = state!,
    host = $('log');
  s.chosen = c.hash;
  $('file').classList.add('wide');
  host.querySelector('.log-diff')?.remove();
  const pane = (
    <section class="log-diff" aria-busy="true">
      <header class="log-diff-head">
        <button type="button" class="log-back" aria-label="Voltar para a lista">
          ←
        </button>
        <div>
          <strong>{c.summary}</strong>
          <span>
            {c.author} · {DAY.format(c.time * 1000)} · <code>{c.hash.slice(0, 11)}</code>
          </span>
        </div>
        <a class="log-open" href={`${urlOf(c.path)}?rev=${c.hash}`} title="Abrir o arquivo como ficou neste commit">
          Abrir nesta versão
        </a>
        {c.review && (
          <a href={c.review} target="_blank" rel="noreferrer">
            Gerrit
          </a>
        )}
      </header>
      <div class="log-diff-body refs-list">
        <p class="calls-note calls-wait">Carregando o diff…</p>
      </div>
    </section>
  ) as HTMLElement;
  host.append(pane);
  drawList();
  const n = asked;
  const text = await fetch(`/api/diff?path=${encodeURIComponent(c.path)}&hash=${c.hash}`)
    .then(r => (r.ok ? r.text() : null))
    .catch(() => null);
  if (n !== asked || state?.chosen !== c.hash || !pane.isConnected) return;
  pane.removeAttribute('aria-busy');
  pane.querySelector('.log-diff-body')!.innerHTML = text === null ? '<p class="refs-none">Não consegui abrir o diff.</p>' : diffHTML(text);
}

function back() {
  if (!state) return;
  state.chosen = '';
  $('log').querySelector('.log-diff')?.remove();
  $('file').classList.remove('wide');
  drawList();
}

export function openLog() {
  const file = view.file;
  if (!file) return;
  openSide('log');
  asked++;
  state = { path: file.path, changes: [], done: false, loading: false, chosen: '' };
  $('log').replaceChildren(
    <>
      <Head label="Commits deste arquivo" name={file.path.split('/').pop()!} />
      <div class="log-list refs-list" />
    </>,
  );
  more();
}

export const toggleLog = () => (!$('log').hidden ? closeRefs() : openLog());

export function listenToLog() {
  const host = $('log');
  host.addEventListener('click', e => {
    const t = e.target as Element;
    if (t.closest('.refs-close')) return closeRefs();
    if (t.closest('.log-back')) return back();
    const row = t.closest<HTMLElement>('.log-row');
    if (row && state && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      e.preventDefault();
      const c = state.changes.find(x => x.hash === row.dataset.hash);
      return c && showDiff(c);
    }
    const line = t.closest<HTMLElement>('.diff-line');
    if (line && state) {
      for (const x of host.querySelectorAll('.diff-line.on')) x.classList.remove('on');
      line.classList.add('on');
      go(state.path, Math.max(1, +line.dataset.line!));
    }
  });
  host.addEventListener(
    'scroll',
    e => {
      const list = e.target as HTMLElement;
      if (list.classList?.contains('log-list') && list.scrollTop + list.clientHeight > list.scrollHeight - 400) more();
    },
    true,
  );
  host.addEventListener('keydown', e => {
    if (e.key === 'Backspace' && state?.chosen && !(e.target instanceof HTMLInputElement)) {
      e.preventDefault();
      back();
    }
  });
}
