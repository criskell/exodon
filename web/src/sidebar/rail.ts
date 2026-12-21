import { RAIL } from '../data/stages.ts';
import { within } from '../model/files.ts';
import { EASE, toggleSide } from './toggle.ts';
import { ROW, drawTree, opened, tree } from './tree.ts';
import { app } from '../state.ts';
import { $, closest } from '../ui/dom.ts';
import { icon } from '../ui/icons.tsx';
import { calm } from '../ui/page.ts';

type Box = [top: number, bottom: number];

export const rail = { path: '', dir: '', on: null as HTMLElement | null, box: null as Box | null };
export const cutOf = ([top, bottom]: Box) => `inset(${top}px 0 ${$('spot').offsetHeight - bottom}px 0 round 10px)`;
export function pickStage(dir: string) {
  rail.dir = dir;
  drawSide();
}
export function drawSide() {
  const path = decodeURIComponent(location.pathname).slice(1).replace(/\/$/, '').replace(/^src\/ast\b/, 'src/parsing');
  if (rail.path !== path) {
    rail.path = path;
    rail.dir = '';
  }
  const stages = [...$('stages').children] as HTMLElement[], all = $('all-bytecodes');
  const on = stages.find(b => rail.dir ? b.dataset.dir === rail.dir : within(path, b.dataset.dir!)) || (path === 'bytecodes' ? all : null);
  for (const b of [...stages, all]) {
    b.classList.toggle('here', b === on);
    if (b === on) b.setAttribute('aria-current', 'true');
    else b.removeAttribute('aria-current');
  }
  const spot = $('spot'), was = rail.on, from = rail.box, to: Box | null = on && [on.offsetTop, on.offsetTop + on.offsetHeight];
  rail.on = on;
  rail.box = to;
  spot.style.opacity = on ? '1' : '0';
  if (!on || !to) return;
  const moving = spot.getAnimations().length ? getComputedStyle(spot).clipPath : '';
  spot.style.clipPath = cutOf(to);
  if (was === on || calm.matches || !document.documentElement.classList.contains('lively')) return;
  for (const a of spot.getAnimations()) a.cancel();
  if (from) {
    const down = to[0] > from[0], far = Math.min(1, Math.abs(to[0] - from[0]) / 400), duration = 380 + 160 * far;
    const reach: Box = down ? [from[0] + (to[0] - from[0]) * .18, to[1] + 5] : [to[0] - 5, from[1] + (to[1] - from[1]) * .18];
    const settle: Box = down ? [to[0] + 4, to[1] - 1] : [to[0] + 1, to[1] - 4];
    spot.animate([
      { clipPath: moving || cutOf(from), easing: 'cubic-bezier(.5, 0, .2, 1)' },
      { clipPath: cutOf(reach), offset: .42, easing: 'cubic-bezier(.4, 0, .1, 1)' },
      { clipPath: cutOf(settle), offset: .78, easing: 'ease-out' },
      { clipPath: cutOf(to) },
    ], { duration });
    const a = was ? stages.indexOf(was) : -1, b = stages.indexOf(on), step = Math.sign(b - a);
    if (a >= 0 && b >= 0) for (let k = a + step, n = 1; k !== b; k += step, n++) {
      stages[k].firstElementChild?.animate({ color: ['var(--soft)', '#fff', 'var(--soft)'], transform: ['none', `translateY(${step * 3}px)`, 'none'] }, { duration: 260, delay: duration * .34 * n / Math.abs(b - a), easing: 'ease-out' });
    }
  } else spot.animate({ clipPath: [cutOf([(to[0] + to[1]) / 2, (to[0] + to[1]) / 2]), cutOf(to)] }, { duration: 260, easing: EASE });
  drawIcon(on.firstElementChild as SVGElement, from ? 150 : 40);
}
export function drawIcon(svg: SVGElement, delay: number) {
  svg.animate({ transform: ['scale(.8)', 'scale(1.1)', 'none'] }, { duration: 420, delay, easing: 'ease-out', fill: 'backwards' });
  [...svg.querySelectorAll<SVGGeometryElement>('path, circle, rect')].filter(x => !x.matches('.solid, .dot')).forEach((x, i) => {
    const size = Math.ceil(x.getTotalLength()) + 1;
    x.animate({ strokeDasharray: [`${size} ${size}`, `${size} ${size}`], strokeDashoffset: [size, 0] }, { duration: 460, delay: delay + i * 45, easing: 'cubic-bezier(.5, 0, .2, 1)', fill: 'backwards' });
  });
}

export function start() {
  $('all-bytecodes').innerHTML = icon('bytes');
  $('toggle').innerHTML = icon('files');
  $('toggle').ariaPressed = String(document.documentElement.classList.contains('side'));
  $('stages').innerHTML = RAIL.map(([name, label, dir]) => `<button data-dir="${dir}" data-name="${label}" aria-label="${label}">${icon(name)}</button>`).join('');
  $('stages').addEventListener('click', e => {
    const dir = closest(e, 'button')?.dataset.dir;
    if (!dir || !app.dirs) return;
    if (!document.documentElement.classList.contains('side')) toggleSide();
    opened.add('src').add(dir);
    drawTree();
    const i = tree.items.findIndex((x: { path: string }) => x.path === dir);
    tree.host.scrollTop = (i - tree.items[i].depth) * ROW;
    tree.render(true);
    pickStage(dir);
    if (calm.matches) return;
    for (const row of tree.inner.children as HTMLCollectionOf<HTMLElement>) {
      const n = +row.dataset.i! - i;
      if (n >= 0 && n < 30) row.animate({ opacity: [0, 1], transform: ['translateX(-14px)', 'none'] }, { duration: 260, delay: n * 14, easing: EASE, fill: 'backwards' });
    }
  });
  addEventListener('resize', drawSide);
}
