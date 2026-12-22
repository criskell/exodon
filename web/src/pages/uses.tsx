import type { HitFile } from '../types.ts';
import { Hit } from '../ui/hits.tsx';
import { $, baseName, dirName, urlOf } from '../ui/dom.ts';
import { visit } from '../router.tsx';

const LIMIT = 3000;

function Group({ file, i }: { file: HitFile; i: number }) {
  return (
    <details class="hits use-group" open id={`use-${i}`} data-path={file.path}>
      <summary>
        <a href={urlOf(file.path)}>{baseName(file.path)}</a> <span>{dirName(file.path).slice(0, -1)}</span>
        <b>{file.hits.length}</b>
      </summary>
      {file.hits.map(hit => (
        <Hit path={file.path} hit={hit} />
      ))}
    </details>
  );
}

export function Uses({ files }: { files: HitFile[] }) {
  const shown: HitFile[] = [];
  let n = 0;
  for (const f of files) {
    if (n >= LIMIT) break;
    shown.push(f);
    n += f.hits.length;
  }
  let layer = '';
  const names = shown.map(f => baseName(f.path));
  const twins = new Set(names.filter((name, i) => names.indexOf(name) !== i));
  return (
    <div class="uses">
      <nav class="uses-index" aria-label="Arquivos com usos">
        {shown.map((f, i) => (
          <button type="button" data-group={`use-${i}`} title={f.path}>
            <span>
              {baseName(f.path)}
              {twins.has(baseName(f.path)) && <small>{f.path.split('/').slice(-2, -1)[0] ?? ''}</small>}
            </span>
            <b>{f.hits.length}</b>
          </button>
        ))}
      </nav>
      <div class="uses-main">
        <div class="uses-bar">
          <input id="uses-filter" placeholder="Filtrar usos por texto ou caminho" aria-label="Filtrar usos" autocomplete="off" spellcheck={false} onInput={filterUses} />
          <button type="button" id="uses-fold" onClick={foldAll}>
            Recolher tudo
          </button>
          <span class="uses-keys">
            <kbd>J</kbd>
            <kbd>K</kbd> próximo e anterior
          </span>
        </div>
        {shown.map((f, i) => (
          <>
            {f.layer !== layer && <h3 class="use-layer">{(layer = f.layer)}</h3>}
            <Group file={f} i={i} />
          </>
        ))}
        {files.length > shown.length && (
          <p class="uses-more">
            Mostrando {shown.length.toLocaleString('pt-BR')} de {files.length.toLocaleString('pt-BR')} arquivos.
          </p>
        )}
      </div>
    </div>
  );
}

function filterUses(e: Event) {
  const q = (e.currentTarget as HTMLInputElement).value.trim().toLowerCase();
  for (const g of document.querySelectorAll<HTMLDetailsElement>('.use-group')) {
    const inPath = !!q && g.dataset.path!.toLowerCase().includes(q);
    let seen = 0;
    for (const h of g.querySelectorAll<HTMLElement>('.hit')) {
      const show = !q || inPath || h.textContent!.toLowerCase().includes(q);
      h.hidden = !show;
      seen += +show;
    }
    g.hidden = !seen;
    const link = document.querySelector<HTMLElement>(`.uses-index [data-group="${g.id}"]`);
    if (link) {
      link.hidden = !seen;
      link.querySelector('b')!.textContent = String(seen);
    }
    if (q && seen) g.open = true;
  }
}

function foldAll(e: Event) {
  const groups = [...document.querySelectorAll<HTMLDetailsElement>('.use-group')],
    open = groups.some(g => g.open);
  for (const g of groups) g.open = !open;
  (e.currentTarget as HTMLElement).textContent = open ? 'Expandir tudo' : 'Recolher tudo';
}

const visible = () => [...document.querySelectorAll<HTMLElement>('.use-group[open]:not([hidden]) .hit:not([hidden])')];

function step(by: number) {
  const all = visible();
  if (!all.length) return;
  const now = document.querySelector<HTMLElement>('.hit.current'),
    i = now ? all.indexOf(now) : -1,
    next = all[Math.max(0, Math.min(all.length - 1, i < 0 ? (by > 0 ? 0 : all.length - 1) : i + by))];
  now?.classList.remove('current');
  next.classList.add('current');
  next.scrollIntoView({ block: 'center' });
  const group = next.closest<HTMLElement>('.use-group');
  for (const a of document.querySelectorAll('.uses-index .on')) a.classList.remove('on');
  document.querySelector(`.uses-index [data-group="${group?.id}"]`)?.classList.add('on');
}

export function listenToUses() {
  addEventListener('keydown', e => {
    if (!location.pathname.startsWith('/symbol/') || e.ctrlKey || e.metaKey || e.altKey) return;
    const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
    if (e.key === 'Escape' && typing && e.target === $('uses-filter')) return (e.target as HTMLInputElement).blur();
    if (typing) return;
    if (e.key === 'j' || e.key === 'k') {
      e.preventDefault();
      return step(e.key === 'j' ? 1 : -1);
    }
    if (e.key === 'Enter') {
      const now = document.querySelector<HTMLElement>('.hit.current');
      if (now) {
        e.preventDefault();
        now.click();
      }
      return;
    }
    if (e.key === 'Escape') {
      const back = document.querySelector<HTMLAnchorElement>('#page .origin');
      if (back) {
        e.preventDefault();
        visit(back.getAttribute('href')!);
      }
    }
  });
  document.addEventListener('click', e => {
    const b = (e.target as Element).closest?.<HTMLElement>('.uses-index [data-group]');
    if (!b) return;
    const g = document.getElementById(b.dataset.group!) as HTMLDetailsElement | null;
    if (!g) return;
    g.open = true;
    g.scrollIntoView({ block: 'start' });
  });
}
