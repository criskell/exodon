import { reading, view } from '../state.ts';
import { $ } from '../ui/dom.ts';
import { code, findAll, LINE, lineAt, lineStart, repaintMarks, reveal, scrolled } from './code.ts';
import { drawMap } from './map.ts';

export function updateFind(step = 0) {
  const total = view.found.length;
  if (total) {
    const file = reading();
    if (step) view.foundNow = (view.foundNow + step + total) % total;
    else {
      const from = lineStart(file, Math.min(file.lines.length, Math.max(1, Math.floor(scrolled() / LINE) + 1)));
      view.foundNow = Math.max(
        0,
        view.found.findIndex(f => f[0] >= from),
      );
    }
    const at = view.found[view.foundNow][0],
      n = lineAt(file, at);
    reveal(n, at - lineStart(file, n));
  }
  drawMap();
  $('find-count').textContent = $('find-input').value ? (total ? `${view.foundNow + 1} de ${total}` : 'Nada') : '';
  repaintMarks();
}
export const placeFind = () => {
  $('find').style.right = `${Math.max(12, innerWidth - $('column').getBoundingClientRect().right + 12)}px`;
};
export function openFind() {
  const selected = getSelection()?.toString() ?? '';
  $('find').hidden = false;
  placeFind();
  if (selected && !selected.includes('\n')) $('find-input').value = selected;
  $('find-input').select();
  findAll($('find-input').value);
  updateFind();
}
export function closeFind() {
  $('find').hidden = true;
  findAll('');
  drawMap();
  repaintMarks();
  code.focus({ preventScroll: true });
}

export function listenToFind() {
  addEventListener('resize', () => {
    if (!$('find').hidden) placeFind();
  });
  $('find-input').addEventListener('input', () => {
    findAll($('find-input').value);
    updateFind();
  });
  $('find-input').addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      updateFind(e.shiftKey ? -1 : 1);
    }
  });
  $('find').addEventListener('submit', e => {
    e.preventDefault();
    updateFind(1);
  });
  $('find-prev').onclick = () => updateFind(-1);
  $('find-close').onclick = closeFind;
}
