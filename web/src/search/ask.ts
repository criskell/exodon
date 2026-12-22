import { hideCard } from '../reader/card.tsx';
import { entriesOf } from '../reader/outline.ts';
import { go } from '../router.tsx';
import { toggleSide } from '../sidebar/toggle.ts';
import { enclosing, reading, sideOpen, view } from '../state.ts';
import { $ } from '../ui/dom.ts';

export function ask(text: string) {
  hideCard();
  if (!sideOpen.value) toggleSide();
  $('q').value = text;
  $('q').focus();
  $('q').setSelectionRange(text.length, text.length);
  $('q').dispatchEvent(new Event('input'));
}
export function stepFunction(by: number) {
  const file = reading(),
    list = entriesOf(file).filter(s => s.end > s.line && !/class|struct|enum|shape/.test(s.kind));
  const now = view.range?.[0] || enclosing.peek()?.line || 0;
  const next = by > 0 ? list.find(s => s.line > now) : list.findLast(s => s.line < now);
  if (next) go(file.path, next.line, { replace: true });
}
