import { booted } from '../boot.ts';
import { KNOWN_AS, STAGES } from '../data/stages.ts';
import { familiesOf, sizeOf } from '../model/files.ts';
import { essentialsOf, inOrder, late, soon, weigh, weights } from '../model/relevance.ts';
import { tools } from '../reader/Header.tsx';
import { revealInTree } from '../sidebar/tree.ts';
import { begin, byName, dirs, stale } from '../state.ts';
import { $, baseName, dirName, urlOf } from '../ui/dom.ts';
import { count, crumbs } from '../ui/format.ts';
import { FileIcon, FOLDER_ICONS, Icon } from '../ui/icons.tsx';
import { ExtLinks, Tinted } from '../ui/names.tsx';
import { OrderSwitch } from '../ui/order.tsx';
import { page, swap } from '../ui/page.ts';
import { signal } from '../ui/signal.ts';

const VIEWS = [
  ['cols', 'Colunas'],
  ['rows', 'Lista'],
] as const;

const Folder = ({ path }: { path: string }) => (
  <li>
    <a class="dir" href={`/${path}/`}>
      <Icon name={FOLDER_ICONS[path] || 'folder'} />
      <span>{baseName(path)}</span>
      <small>{KNOWN_AS[path] || ''}</small>
      <em>{count(sizeOf(path), 'arquivo', 'arquivos')}</em>
    </a>
  </li>
);

const Listing = ({ path }: { path: string }) => {
  const d = dirs().get(path)!,
    up = path.slice(0, Math.max(0, path.lastIndexOf('/')));
  return (
    <>
      {path && (
        <li>
          <a href={`/${up}${path.includes('/') ? '/' : ''}`}>
            <Icon name="up" />
            <span>..</span>
          </a>
        </li>
      )}
      {d.dirs
        .filter(p => !late(p))
        .map(p => (
          <Folder path={p} />
        ))}
      {inOrder(familiesOf(d.files)).map(x => (
        <li>
          <a href={urlOf(x.path)}>
            {x.files.length > 1 ? <Icon name="pair" /> : <FileIcon path={x.path} />}
            <span>
              <Tinted name={x.label} />
            </span>
          </a>
          {x.files.length > 1 && (
            <nav>
              <ExtLinks files={x.files} />
            </nav>
          )}
        </li>
      ))}
      {d.dirs.filter(late).map(p => (
        <Folder path={p} />
      ))}
    </>
  );
};

export function drawListing() {
  const path = listing.peek(),
    d = dirs().get(path),
    host = $('listing');
  if (!d || !host) return;
  if (!byName() && !weights.has(d.files[0])) weigh(path);
  host.replaceChildren(<Listing path={path} />);
}

export const listing = signal('');
const layout = signal<'cols' | 'rows'>(localStorage.view === 'rows' ? 'rows' : 'cols');

const pickLayout = (view: 'cols' | 'rows') => {
  localStorage.view = view;
  swap(() => {
    layout.value = view;
  }, 'journey');
};

const Views = () => (
  <div class="views">
    {VIEWS.map(([view, name]) => (
      <button type="button" data-view={view} title={name} aria-label={name} aria-pressed={() => layout.value === view} onClick={() => pickLayout(view)}>
        <Icon name={view} />
      </button>
    ))}
  </div>
);

const Directory = ({ path, stage }: { path: string; stage?: string }) => {
  const key = essentialsOf(path),
    name = baseName(path);
  return (
    <>
      <h1>{name}</h1>
      {stage && <p class="lead">{stage}.</p>}
      {key.length > 0 && (
        <>
          <h2 class="part">Essenciais</h2>
          <ul id="essentials">
            {key.map(x => (
              <li>
                <a href={urlOf(x.path)}>
                  <FileIcon path={x.path} />
                  <b>
                    <Tinted name={x.name} />
                  </b>
                  <span>{x.what}</span>
                </a>
              </li>
            ))}
          </ul>
          <h2 class="part">Tudo em {name}</h2>
        </>
      )}
      <ul id="listing" class={() => (layout.value === 'cols' ? 'names listing cols' : 'names listing')} />
    </>
  );
};

export async function directory(path: string, top?: number) {
  const visit = begin();
  await booted;
  if (stale(visit)) return;
  if (!dirs().has(path))
    return page(
      <>
        <h1>Pasta não encontrada</h1>
        <p>{path} não existe nesta revisão.</p>
      </>,
      'Não encontrada',
    );
  if (!byName()) await soon(weigh(path), 150);
  if (stale(visit)) return;
  const stage = STAGES.find(([, , files]) => dirName(files[0]) === `${path}/`);
  return swap(() => {
    if (stale(visit)) return;
    page(<Directory path={path} stage={stage?.[1]} />, path, top, crumbs(path));
    listing.value = path;
    drawListing();
    tools.value = (
      <>
        <OrderSwitch />
        <Views />
      </>
    );
    if (top) scrollTo(0, top);
    revealInTree(path);
  });
}
