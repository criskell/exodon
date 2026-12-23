import { $ } from '../ui/dom.ts';

const TYPED = /^(calls|defs|code|comments):(.*)$/;

export function markSyntax(q: string) {
  const used = new Set<string>();
  for (const w of q.split(/\s+/)) {
    const m = /^(-?file|lang|case|in|calls|defs|code|comments):/.exec(w);
    if (m) used.add(/^(calls|defs|code|comments)$/.test(m[1]) ? 'only' : m[1]);
  }
  if (/"[^"]+"/.test(q)) used.add('quote');
  for (const el of $('s-syntax')?.children ?? []) el.classList.toggle('on', used.has((el as HTMLElement).dataset.key!));
}

export function typedFilters(q: string) {
  let only = '',
    within = '';
  const words = q
    .split(/\s+/)
    .filter(Boolean)
    .flatMap(w => {
      const inside = /^in:(.*)$/.exec(w);
      if (inside) {
        within = inside[1];
        return [];
      }
      const kind = TYPED.exec(w);
      if (kind) {
        only = kind[1];
        return kind[2] ? [kind[2]] : [];
      }
      return [w];
    });
  return { q: words.join(' '), only, within, typed: !!(only || within) };
}

export const chosenOnly = () => $('s-only')?.querySelector('[aria-pressed=true]')?.getAttribute('data-only') ?? '';

export function showOnly(value: string) {
  for (const b of $('s-only')?.querySelectorAll('button') ?? []) b.setAttribute('aria-pressed', String(b.dataset.only === value));
}
