import { hideCard } from '../reader/card.ts';
import { entriesOf } from '../reader/outline.ts';
import { go } from '../router.ts';
import { runSearch } from './search.tsx';
import { toggleSide } from '../sidebar/toggle.ts';
import { app, reading, view } from '../state.ts';
import { $, closest } from '../ui/dom.ts';
import { calm } from '../ui/page.ts';

export function ask(text: string) {
  hideCard();
  if (!document.documentElement.classList.contains('side')) toggleSide();
  $('q').value = text;
  $('q').focus();
  $('q').setSelectionRange(text.length, text.length);
  $('q').dispatchEvent(new Event('input'));
}
export function stepFunction(by: number) {
  const file = reading(), list = entriesOf(file).filter(s => s.end > s.line && !/class|struct|enum|shape/.test(s.kind));
  const now = view.range?.[0] || app.within || 0;
  const next = by > 0 ? list.find(s => s.line > now) : list.findLast(s => s.line < now);
  if (next) go(file.path, next.line, { replace: true });
}

export function start() {
  document.addEventListener('click', e => {
    if (closest(e, '#more-files')) {
      app.most += 40;
      runSearch();
      return;
    }
    if (closest(e, '#to-lines')) return $('options')?.scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth' });
    const b = closest(e, '[data-try]');
    if (b) ask(b.dataset.try!);
  });
  $('percent').onclick = () => ask(':');
}
