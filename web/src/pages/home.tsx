import { PROJECTS, type ProjectName } from '../project.ts';
import { booted } from '../boot.ts';
import { JOURNEYS, STAGES, TIERS_OF } from '../data/stages.ts';
import { getJSON } from '../model/api.ts';
import { loaded } from '../model/source.ts';
import { Excerpt } from '../reader/Excerpt.tsx';
import { markTiers, tree } from '../sidebar/tree.ts';
import { at, begin, repo, stale, visiting } from '../state.ts';
import type { Symbol as SymbolInfo } from '../types.ts';
import { $, baseName, dirName, urlOf } from '../ui/dom.ts';
import { symbolURL } from '../ui/format.ts';
import { page, swap } from '../ui/page.ts';

const projectOfJourney = (name: string): ProjectName => JOURNEYS.find(j => j[1] === name)?.[2] ?? 'v8';

export async function journey(name: string): Promise<Node> {
  const s = await getJSON<SymbolInfo>('symbol', { name });
  const linux = projectOfJourney(name) === 'linux',
    TIERS = TIERS_OF[linux ? 'linux' : 'v8'];
  const steps = (s.trail?.steps || []).filter(x => x.label in TIERS).slice(linux ? 0 : 2);
  const files = await Promise.all(steps.map(x => loaded(x.path)));
  return (
    <>
      {steps.map((x, i) => (
        <Excerpt file={files[i]} line={x.line} most={9} title={x.label} note={TIERS[x.label]} />
      ))}
      <p class="lead">
        {linux ? 'A syscall aqui é ' : 'O bytecode aqui é '}
        <a href={symbolURL(name)}>{name}</a>. A página dele mostra o caminho completo e os usos.
      </p>
    </>
  );
}

async function pick(name: string, button: HTMLElement) {
  sessionStorage.journey = name;
  const visit = visiting(),
    body = await journey(name);
  if (stale(visit) || sessionStorage.journey !== name) return;
  swap(() => {
    if (stale(visit) || sessionStorage.journey !== name) return;
    $('journey')?.replaceChildren(body);
    markTiers(name);
    const project = projectOfJourney(name);
    $('expression')?.replaceChildren(button.querySelector('strong')?.textContent ?? '');
    $('who')?.replaceChildren(PROJECTS[project].title);
    $('hero')?.querySelector('v8-art')?.setAttribute('data-shape', project);
    for (const x of document.querySelectorAll('[data-journey]')) x.setAttribute('aria-pressed', String(x === button));
  }, 'journey');
}

const Home = ({ code, name, body }: { code: string; name: string; body: Node }) => (
  <>
    <section id="hero">
      <v8-art aria-hidden="true" data-shape={projectOfJourney(name)}>
        <canvas />
      </v8-art>
      <h1>
        O que o <span id="who">{PROJECTS[projectOfJourney(name)].title}</span>
        <br />
        faz com
        <br />
        <span id="expression">{code}</span>
        <i class="caret" />
      </h1>
      <p class="lead">Uma expressão de JavaScript passa pelos compiladores do V8, e uma chamada de sistema atravessa as camadas do Linux. Escolha uma e leia o trecho real de cada etapa.</p>
      <ul id="menu">
        {JOURNEYS.map(([js, n]) => (
          <li>
            <button type="button" data-journey={n} aria-pressed={n === name} onClick={e => pick(n, e.currentTarget)}>
              <strong>{js}</strong>
              <span>{n}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
    <div id="journey" class="steps">
      {body}
    </div>
    <div class="parts">
      {STAGES.map(([stage, what, files]) => (
        <section>
          <h2>
            <a href={`/${dirName(files[0])}`}>{stage}</a>
          </h2>
          <p>{what}</p>
          <ul>
            {files
              .filter(p => repo.set.has(p))
              .map(p => (
                <li>
                  <a href={urlOf(p)}>{baseName(p)}</a>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  </>
);

export function revealHome() {
  at.value = '';
  tree.active = -1;
  tree.render(true);
}

export async function home(top?: number) {
  const visit = begin();
  const [code, name] = JOURNEYS.find(j => j[1] === sessionStorage.journey) || JOURNEYS[0];
  const [body] = await Promise.all([journey(name), booted]);
  if (stale(visit)) return;
  return swap(() => {
    if (stale(visit)) return;
    revealHome();
    page(<Home code={code} name={name} body={body} />, '', top);
    markTiers(name);
  });
}
