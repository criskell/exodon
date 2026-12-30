import { go } from '../router.tsx';
import { reading, view } from '../state.ts';
import { $ } from '../ui/dom.ts';
import { hideCard } from './card.tsx';
import { code, HEAD, repaintMarks, scrollToLine, topLine, yOf } from './code.ts';
import { closeFind } from './find.ts';
import { entriesOf } from './outline.ts';
import { functionAt } from './map.ts';

let start: { top: number; line: number; range: [number, number] | null } | null = null;

export function lineAsked(asked: string, from: number, total: number): [number, number] | null {
  const m = /^\s*([+-]?)(\d+)(?:\s*[-:]\s*(\d*))?\s*$/.exec(asked);
  if (!m) return null;
  const within = (n: number) => Math.min(total, Math.max(1, n)),
    line = within(m[1] ? from + +(m[1] + m[2]) : +m[2]);
  return [line, asked.includes(':') || !m[3] ? line : Math.max(line, within(+m[3]))];
}

const asked = () => start && lineAsked($('jump-input').value, start.line, reading().lines.length);

function preview() {
  if (!start) return;
  const range = asked(),
    total = reading().lines.length.toLocaleString('pt-BR');
  $('jump-at').textContent = (range && functionAt(range[0])?.name) || `de ${total}`;
  view.range = range ?? start.range;
  if (range) scrollToLine(yOf(range[0]) - (innerHeight - HEAD) * 0.3);
  else scrollTo(0, start.top);
  repaintMarks();
}

export function openJump(text = '') {
  hideCard();
  if (!$('find').hidden) closeFind();
  entriesOf(reading());
  start ??= { top: scrollY, line: view.range?.[0] ?? topLine(), range: view.range };
  const input = $('jump-input');
  $('jump').hidden = false;
  $('jump').style.right = `${Math.max(12, innerWidth - $('column').getBoundingClientRect().right + 12)}px`;
  input.value = text;
  input.focus();
  preview();
}

function finish(back: boolean) {
  const from = start;
  if (!from) return;
  start = null;
  $('jump').hidden = true;
  view.range = from.range;
  if (back) scrollTo(0, from.top);
  repaintMarks();
}

export function listenToJump() {
  $('jump-input').addEventListener('input', preview);
  $('jump-input').addEventListener('blur', () => finish(false));
  $('jump-input').addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    finish(true);
    code.focus({ preventScroll: true });
  });
  $('jump').addEventListener('submit', e => {
    e.preventDefault();
    const range = asked();
    finish(true);
    if (range) go(reading().path, range[0], { end: range[1] });
    else code.focus({ preventScroll: true });
  });
}
