import { anchor, type Fn, summary } from './story.ts';

function jump(e: MouseEvent) {
  document.getElementById((e.currentTarget as HTMLElement).dataset.to!)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export function Toc({ fns }: { fns: Fn[] }) {
  return (
    <>
      <li>
        <button type="button" data-to="lab-top" onClick={jump}>
          <strong>Código</strong>
          <span>editor e saída</span>
        </button>
      </li>
      {fns.map(fn => (
        <li>
          <button type="button" data-to={anchor(fn)} onClick={jump}>
            <strong>{fn.title || 'Script'}</strong>
            <span class={fn.steps.some(s => s.kind === 'down') ? 'fell' : ''}>{summary(fn)}</span>
          </button>
        </li>
      ))}
    </>
  );
}

let watching: IntersectionObserver | undefined;

export function watch() {
  watching?.disconnect();
  const seen = new Map<string, boolean>();
  watching = new IntersectionObserver(
    entries => {
      for (const e of entries) seen.set(e.target.id, e.isIntersecting);
      const on = [...document.querySelectorAll<HTMLElement>('#lab-top, .lab-fn')].find(el => seen.get(el.id))?.id;
      for (const a of document.querySelectorAll<HTMLElement>('#lab-toc button')) a.classList.toggle('on', a.dataset.to === on);
    },
    { rootMargin: '-120px 0px -45% 0px' },
  );
  for (const el of document.querySelectorAll('#lab-top, .lab-fn')) watching.observe(el);
}
