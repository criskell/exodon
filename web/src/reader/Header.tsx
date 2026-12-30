import { inner, projectOf } from '../project.ts';
import { visit } from '../router.tsx';
import { enclosing, head, headOf, progress, reading, view } from '../state.ts';
import type { SourceFile } from '../types.ts';
import { $, baseName, urlOf } from '../ui/dom.ts';
import { crumbs } from '../ui/format.ts';
import { placeIcon } from '../ui/icons.tsx';
import { type Child, mount, raw } from '../ui/jsx-runtime.ts';
import { batch, signal } from '../ui/signal.ts';
import { blaming, toggleBlame } from './blame.tsx';
import { openJump } from './jump.ts';
import { toggleLog } from './log.tsx';
import { DEAD, LINE, scrollToLine, topLine, torqueAt, yOf } from './code.ts';
import { allFolded, foldsOf, toggleAll, unfoldTo } from './fold.ts';

type Range = [number, number] | null;

export const place = signal('');
export const title = signal('exodon');
export const trail = signal<Child>(null);
export const variants = signal<Child>(null);
export const tools = signal<Child>(null);

const spot = signal<{ path: string; range: Range } | null>(null);
const copied = signal(false);

export function entitle(heading: { icon: string; name: string; trail: Child; variants?: Child; tools?: Child }) {
  batch(() => {
    place.value = heading.icon;
    title.value = heading.name;
    trail.value = heading.trail;
    variants.value = heading.variants ?? null;
    tools.value = heading.tools ?? null;
  });
}

const rangeText = (range: Range, first: string, last: string) => (range ? first + range[0] + (range[1] > range[0] ? last + range[1] : '') : '');

const COPY = '<svg viewBox="0 0 16 16"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5"/></svg>';
const DONE = '<svg viewBox="0 0 16 16"><path d="m3 8.5 3.3 3.3L13 4.8"/></svg>';

let copiedTimer = 0;
export async function copyPlace() {
  await navigator.clipboard.writeText(reading().path + rangeText(view.range, ':', '-'));
  copied.value = true;
  clearTimeout(copiedTimer);
  copiedTimer = window.setTimeout(() => {
    copied.value = false;
  }, 1400);
}

export function markPlace() {
  const now = spot.peek(),
    path = view.file?.path ?? '',
    range = view.range;
  if (now && now.path === path && now.range?.[0] === range?.[0] && now.range?.[1] === range?.[1]) return;
  spot.value = path ? { path, range: range && [range[0], range[1]] } : null;
}

const Copy = () => (
  <button
    type="button"
    id="copy"
    title="Copiar a referência (Y)"
    onClick={copyPlace}
    html={() => (copied.value ? `${DONE}Copiado` : COPY + (spot.value?.range ? `Copiar ${rangeText(spot.value.range, ':', '-')}` : 'Copiar caminho'))}
  />
);

let linkedTimer = 0;
const linked = signal(false);

async function copyPermalink() {
  const file = reading(),
    rev = file.rev || headOf(file.path);
  await navigator.clipboard.writeText(`${location.origin}${urlOf(file.path)}?rev=${rev}${rangeText(view.range, '#L', '-L')}`);
  linked.value = true;
  clearTimeout(linkedTimer);
  linkedTimer = window.setTimeout(() => {
    linked.value = false;
  }, 1400);
}

const LINK = '<svg viewBox="0 0 16 16"><path d="M6.5 9.5a3 3 0 0 0 4.2 0l2.1-2.1a3 3 0 0 0-4.2-4.2l-.9.9"/><path d="M9.5 6.5a3 3 0 0 0-4.2 0L3.2 8.6a3 3 0 0 0 4.2 4.2l.9-.9"/></svg>';

const Permalink = () => (
  <button type="button" id="permalink" title="Copiar um link fixo para esta versão do arquivo" onClick={copyPermalink} html={() => (linked.value ? `${DONE}Copiado` : `${LINK}Permalink`)} />
);

const History = () => (
  <button
    type="button"
    id="history"
    title="Histórico de cada linha (H)"
    aria-pressed={() => String(blaming.value)}
    onClick={toggleBlame}
    html={'<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.5"/><path d="M8 5v3.2l2 1.3"/></svg>Histórico'}
  />
);

const FOLD_ALL = '<svg viewBox="0 0 16 16"><path d="M2.5 8h11M5.5 2.5 8 5l2.5-2.5M5.5 13.5 8 11l2.5 2.5"/></svg>';
const UNFOLD_ALL = '<svg viewBox="0 0 16 16"><path d="M2.5 8h11M5.5 5 8 2.5 10.5 5M5.5 11 8 13.5l2.5-2.5"/></svg>';

const FoldAll = () => (
  <button
    type="button"
    id="fold-all"
    title="Recolher ou expandir todas as funções (Shift F)"
    aria-label="Recolher todas as funções"
    aria-pressed={() => String(allFolded.value)}
    onClick={toggleAll}
    html={() => (allFolded.value ? UNFOLD_ALL : FOLD_ALL)}
  />
);

const Log = () => (
  <button
    type="button"
    id="log-open"
    title="Commits deste arquivo (L)"
    onClick={toggleLog}
    html={'<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="2.2"/><path d="M8 1.5v4.3M8 10.2v4.3"/></svg>Commits'}
  />
);

function openTorque(file: SourceFile) {
  const line = view.range?.[0] ?? topLine(),
    origin = torqueAt(file, line);
  if (origin) visit(urlOf(origin[1], origin[2]));
}

const TorqueOpen = ({ file }: { file: SourceFile }) => (
  <button type="button" id="torque-open" title="Este arquivo é gerado pelo Torque: abrir a origem da linha atual" onClick={() => openTorque(file)}>
    Abrir no .tq
  </button>
);

const AHEAD = 3;

function nextDead(file: SourceFile) {
  const top = topLine() + AHEAD,
    range = file.dead.find(([a]) => a > top) ?? file.dead[0];
  if (!range) return;
  unfoldTo(range[0]);
  scrollToLine(yOf(range[0]) - AHEAD * LINE);
}

const DeadLines = ({ file }: { file: SourceFile }) => {
  const n = file.dead.reduce((sum, [a, b]) => sum + b - a + 1, 0);
  return (
    <button type="button" id="dead-lines" title={`${DEAD}. Clique para ir ao próximo trecho.`} onClick={() => nextDead(file)}>
      {n.toLocaleString('pt-BR')} {n === 1 ? 'linha' : 'linhas'} fora de build
    </button>
  );
};

const GitHub = () => (
  <a
    class="out"
    target="_blank"
    rel="noreferrer"
    href={() =>
      spot.value &&
      `https://github.com/${projectOf(spot.value.path).github}/blob/${view.file?.rev || (head.value && headOf(spot.value.path))}/${inner(spot.value.path)}${rangeText(spot.value.range, '#L', '-L')}`
    }
  >
    GitHub
    <svg aria-hidden="true" viewBox="0 0 16 16">
      <path d="M5 11 11.5 4.5M6 4h6v6" />
    </svg>
  </a>
);

const Within = ({ file }: { file: SourceFile }) => (
  <a id="within" href={() => enclosing.value && urlOf(file.path, enclosing.value.line)}>
    {() => {
      const s = enclosing.value,
        owner = s?.scope.split('::').pop() ?? '';
      return (
        s && (
          <>
            {/^[A-Z]/.test(owner) && `${owner}::`}
            <b>{s.name}</b>
          </>
        )
      );
    }}
  </a>
);

const Variants = ({ file }: { file: SourceFile }) => (
  <>
    {file.companions.length > 0 && (
      <div class="seg">
        {file.companions.map(([name, path]) =>
          path === file.path ? (
            <b>{name}</b>
          ) : (
            <a href={urlOf(path)} title="Trocar (O)">
              {name}
            </a>
          ),
        )}
      </div>
    )}
    {file.arches.length > 0 && (
      <select id="arch" aria-label="Arquitetura" onChange={e => visit(urlOf((e.currentTarget as unknown as HTMLSelectElement).value))}>
        {file.arches.map(([name, path]) => (
          <option value={path} selected={path === file.path}>
            {name}
          </option>
        ))}
      </select>
    )}
  </>
);

export function drawHeader(file: SourceFile) {
  const ext = file.companions.find(c => c[1] === file.path)?.[0] || '';
  $('map').hidden = false;
  entitle({
    icon: placeIcon(file.path),
    name: baseName(file.path).slice(0, ext ? -ext.length : undefined),
    trail: (
      <>
        {raw(crumbs(file.path))}
        <Within file={file} />
      </>
    ),
    variants: <Variants file={file} />,
    tools: (
      <>
        {file.dead.length > 0 && <DeadLines file={file} />}
        {file.torque.length > 0 && <TorqueOpen file={file} />}
        {foldsOf(file).size > 0 && <FoldAll />}
        {!file.rev && <History />}
        <Log />
        <Copy />
        <Permalink />
        {() => head.value && <GitHub />}
      </>
    ),
  });
  markPlace();
}

export const Header = () => (
  <>
    <span id="place">{() => raw(place.value)}</span>
    <div id="who">
      <div id="title">
        <strong id="name">{title}</strong>
        <div id="variants">{variants}</div>
      </div>
      <nav id="crumbs" aria-label="Caminho">
        {trail}
      </nav>
    </div>
    <button type="button" id="percent" title="Ir para uma linha (digite o número)" onClick={() => openJump()}>
      {progress}
    </button>
    <div id="tools">{tools}</div>
  </>
);

export function mountHeader() {
  mount($('row'), <Header />);
}
