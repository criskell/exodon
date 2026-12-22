import { ownerOf, PROJECTS } from '../project.ts';
import { RAIL_OF } from '../data/stages.ts';
import { within } from '../model/files.ts';
import { here, repo, sideOpen, theme } from '../state.ts';
import { $ } from '../ui/dom.ts';
import { Icon } from '../ui/icons.tsx';
import { mount } from '../ui/jsx-runtime.ts';
import { calm, moving, swap } from '../ui/page.ts';
import { effect } from '../ui/signal.ts';
import { EASE, toggleSide } from './toggle.ts';
import { drawTree, opened, ROW, tree } from './tree.ts';

type Box = [top: number, bottom: number];

export const rail = { path: '', dir: '', on: null as HTMLElement | null, box: null as Box | null };
export const cutOf = ([top, bottom]: Box) => `inset(${top}px 0 ${$('spot').offsetHeight - bottom}px 0 round 10px)`;
export function pickStage(dir: string) {
  rail.dir = dir;
  drawSide();
}
const indexOfHere = () => PROJECTS[here.value ?? 'v8'];

export function drawSide() {
  const address = decodeURIComponent(location.pathname).slice(1);
  here.value = address ? (ownerOf(address) ?? here.peek()) : null;
  const path = decodeURIComponent(location.pathname)
    .slice(1)
    .replace(/\/$/, '')
    .replace(/^v8\/src\/ast\b/, 'v8/src/parsing');
  if (rail.path !== path) {
    rail.path = path;
    rail.dir = '';
  }
  const stages = [...$('stages').children] as HTMLElement[],
    all = $('all-bytecodes');
  const on = stages.find(b => (rail.dir ? b.dataset.dir === rail.dir : within(path, b.dataset.dir ?? ''))) || (/^(bytecodes|syscalls)$/.test(path) ? all : null);
  for (const b of [...stages, all]) {
    b.classList.toggle('here', b === on);
    if (b === on) b.setAttribute('aria-current', 'true');
    else b.removeAttribute('aria-current');
  }
  const spot = $('spot'),
    was = rail.on,
    from = rail.box,
    to: Box | null = on && [on.offsetTop, on.offsetTop + on.offsetHeight];
  rail.on = on;
  rail.box = to;
  spot.style.opacity = on ? '1' : '0';
  if (!on || !to) return;
  const moving = spot.getAnimations().length ? getComputedStyle(spot).clipPath : '';
  spot.style.clipPath = cutOf(to);
  if (was === on || calm.matches || !document.documentElement.classList.contains('lively')) return;
  for (const a of spot.getAnimations()) a.cancel();
  if (from) {
    const down = to[0] > from[0],
      far = Math.min(1, Math.abs(to[0] - from[0]) / 400),
      duration = 380 + 160 * far;
    const reach: Box = down ? [from[0] + (to[0] - from[0]) * 0.18, to[1] + 5] : [to[0] - 5, from[1] + (to[1] - from[1]) * 0.18];
    const settle: Box = down ? [to[0] + 4, to[1] - 1] : [to[0] + 1, to[1] - 4];
    spot.animate(
      [
        { clipPath: moving || cutOf(from), easing: 'cubic-bezier(.5, 0, .2, 1)' },
        { clipPath: cutOf(reach), offset: 0.42, easing: 'cubic-bezier(.4, 0, .1, 1)' },
        { clipPath: cutOf(settle), offset: 0.78, easing: 'ease-out' },
        { clipPath: cutOf(to) },
      ],
      { duration },
    );
    const a = was ? stages.indexOf(was) : -1,
      b = stages.indexOf(on),
      step = Math.sign(b - a);
    if (a >= 0 && b >= 0)
      for (let k = a + step, n = 1; k !== b; k += step, n++) {
        stages[k].firstElementChild?.animate(
          { color: ['var(--soft)', '#fff', 'var(--soft)'], transform: ['none', `translateY(${step * 3}px)`, 'none'] },
          { duration: 260, delay: (duration * 0.34 * n) / Math.abs(b - a), easing: 'ease-out' },
        );
      }
  } else spot.animate({ clipPath: [cutOf([(to[0] + to[1]) / 2, (to[0] + to[1]) / 2]), cutOf(to)] }, { duration: 260, easing: EASE });
  drawIcon(on.firstElementChild as SVGElement, from ? 150 : 40);
}
export function drawIcon(svg: SVGElement, delay: number) {
  svg.animate({ transform: ['scale(.8)', 'scale(1.1)', 'none'] }, { duration: 420, delay, easing: 'ease-out', fill: 'backwards' });
  [...svg.querySelectorAll<SVGGeometryElement>('path, circle, rect')]
    .filter(x => !x.matches('.solid, .dot'))
    .forEach((x, i) => {
      const size = Math.ceil(x.getTotalLength()) + 1;
      x.animate(
        { strokeDasharray: [`${size} ${size}`, `${size} ${size}`], strokeDashoffset: [size, 0] },
        { duration: 460, delay: delay + i * 45, easing: 'cubic-bezier(.5, 0, .2, 1)', fill: 'backwards' },
      );
    });
}

function openStage(dir: string) {
  if (!repo.dirs) return;
  if (!sideOpen.value) toggleSide();
  for (let i = dir.indexOf('/'); i > 0; i = dir.indexOf('/', i + 1)) opened.add(dir.slice(0, i));
  opened.add(dir);
  drawTree();
  const i = tree.items.findIndex(x => x.path === dir);
  tree.host.scrollTop = (i - tree.items[i].depth) * ROW;
  tree.render(true);
  pickStage(dir);
  if (calm.matches) return;
  for (const row of tree.inner.children as HTMLCollectionOf<HTMLElement>) {
    const n = +row.dataset.i! - i;
    if (n >= 0 && n < 30) row.animate({ opacity: [0, 1], transform: ['translateX(-14px)', 'none'] }, { duration: 260, delay: n * 14, easing: EASE, fill: 'backwards' });
  }
}

async function flipTheme(button: HTMLElement) {
  const root = document.documentElement,
    r = button.getBoundingClientRect(),
    x = r.left + r.width / 2,
    y = r.top + r.height / 2;
  await swap(() => {
    theme.value = theme.peek() === 'dark' ? 'light' : 'dark';
  }, 'theme');
  if (root.dataset.motion === 'theme' && moving)
    moving.ready
      .then(() =>
        root.animate(
          { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${Math.hypot(innerWidth, innerHeight)}px at ${x}px ${y}px)`] },
          { duration: 520, easing: 'cubic-bezier(.4, 0, .2, 1)', pseudoElement: '::view-transition-new(root)' },
        ),
      )
      .catch(() => {});
}

export const Rail = () => (
  <>
    <i id="spot" />
    <a id="home" href="/" data-name="Início">
      <svg role="img" aria-label="Início" viewBox="0 0 16 16">
        <path d="M0 1h4v5H0zM12 1h4v5h-4zM2 6h4v4H2zM10 6h4v4h-4z" />
        <path class="tip" d="M5 10h6v5H5z" />
      </svg>
    </a>
    <button type="button" id="toggle" data-name="Arquivos (Ctrl B)" aria-label="Árvore de arquivos" aria-pressed={sideOpen} onClick={toggleSide}>
      <Icon name="files" />
    </button>
    <div id="stages">
      {() =>
        (here.value ? RAIL_OF[here.value] : []).map(([name, label, dir]) => (
          <button type="button" data-dir={dir} data-name={label} aria-label={label} onClick={() => openStage(dir)}>
            <Icon name={name} />
          </button>
        ))
      }
    </div>
    <a id="all-bytecodes" hidden={() => !here.value} href={() => `/${indexOfHere().indexPage}`} data-name={() => indexOfHere().indexTitle} aria-label={() => indexOfHere().indexTitle}>
      <Icon name="bytes" />
    </a>
    <a id="lab" hidden={() => here.value !== 'v8'} href="/run" data-name="Laboratório" aria-label="Laboratório">
      <Icon name="play" />
    </a>
    <button
      type="button"
      id="theme"
      aria-label={() => (theme.value === 'dark' ? 'Tema claro' : 'Tema escuro')}
      title={() => (theme.value === 'dark' ? 'Tema claro' : 'Tema escuro')}
      onClick={e => flipTheme(e.currentTarget)}
    >
      <svg aria-hidden="true" viewBox="0 0 16 16">
        <path d="M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12z" />
        <path d="M8 2a6 6 0 0 1 0 12z" fill="currentColor" />
      </svg>
    </button>
  </>
);

export function mountRail() {
  mount($('rail'), <Rail />);
  effect(() => {
    document.documentElement.dataset.theme = theme.value;
    localStorage.look = theme.value;
  });
  addEventListener('resize', drawSide);
}
