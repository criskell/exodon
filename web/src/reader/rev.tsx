import { getJSON } from '../model/api.ts';
import { go } from '../router.tsx';
import { view } from '../state.ts';
import type { Change, SourceFile } from '../types.ts';
import { $, urlOf } from '../ui/dom.ts';
import { LINE, scrolled } from './code.ts';
import { ago } from './log.tsx';

const DAY = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' });
const PAGES = 5;

let shown = '';

async function find(path: string, rev: string) {
  for (let page = 0; page < PAGES; page++) {
    const list = await getJSON<Change[]>('log', { path, skip: page * 100 }).catch(() => null);
    if (!list?.length) return null;
    const hit = list.find(c => c.hash.startsWith(rev) || rev.startsWith(c.hash));
    if (hit) return hit;
    if (list.length < 100) return null;
  }
  return null;
}

const currentLine = () => view.range?.[0] ?? Math.max(1, Math.floor(scrolled() / LINE) + 1);

export function drawRev(file: SourceFile) {
  const bar = $('rev-bar');
  if (!file.rev) {
    bar.hidden = true;
    shown = '';
    return;
  }
  const rev = file.rev,
    key = `${file.path}@${rev}`;
  if (shown === key && !bar.hidden) return;
  shown = key;
  bar.hidden = false;
  bar.replaceChildren(
    <>
      <span class="rev-tag">Versão antiga</span>
      <code title={rev}>{rev.slice(0, 11)}</code>
      <span class="rev-sum">…</span>
      <span class="rev-note" title="O texto é desta versão, mas os nomes levam às definições do código atual.">
        links seguem o código atual
      </span>
      <a
        class="rev-now"
        href={urlOf(file.path)}
        onClick={e => {
          e.preventDefault();
          e.stopPropagation();
          go(file.path, currentLine(), { rev: '' });
        }}
      >
        ver versão atual
      </a>
    </>,
  );
  find(file.path, rev).then(c => {
    if (shown !== key) return;
    const sum = bar.querySelector('.rev-sum')!;
    if (!c) {
      sum.textContent = '';
      return;
    }
    sum.replaceChildren(
      <>
        <b>{c.summary}</b>
        <time title={DAY.format(c.time * 1000)}>
          {' · '}
          {DAY.format(c.time * 1000)} ({ago(c.time)})
        </time>
      </>,
    );
  });
}
