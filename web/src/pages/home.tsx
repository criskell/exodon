import { type Project, PROJECTS, type ProjectName } from '../project.ts';
import { booted } from '../boot.ts';
import { JOURNEYS, STAGES_OF, TIERS_OF } from '../data/stages.ts';
import { getJSON } from '../model/api.ts';
import { loaded } from '../model/source.ts';
import { Excerpt } from '../reader/Excerpt.tsx';
import { markTiers, tree } from '../sidebar/tree.ts';
import { at, begin, repo, stale, visiting } from '../state.ts';
import type { Symbol as SymbolInfo } from '../types.ts';
import { $, baseName, dirName, urlOf } from '../ui/dom.ts';
import { symbolURL } from '../ui/format.ts';
import { page, swap } from '../ui/page.ts';

const LEADS: Record<ProjectName, string> = {
  v8: 'Uma expressão de JavaScript passa pelo parser, pelo Ignition e pelos compiladores do V8. Escolha uma e leia o trecho real de cada etapa.',
  linux: 'Uma chamada de sistema sai do programa, passa pela tabela do x86 e atravessa as camadas do kernel. Escolha uma e leia o trecho real de cada etapa.',
};

const journeysOf = (project: ProjectName) => JOURNEYS.filter(j => j[2] === project);
const projectOfJourney = (name: string): ProjectName => JOURNEYS.find(j => j[1] === name)?.[2] ?? 'v8';
const journeyKey = (project: ProjectName) => `journey.${project}`;

export async function journey(name: string): Promise<Node> {
  const s = await getJSON<SymbolInfo>('symbol', { name });
  const project = projectOfJourney(name),
    tiers = TIERS_OF[project];
  const steps = (s.trail?.steps || []).filter(x => x.label in tiers).slice(project === 'v8' ? 2 : 0);
  const files = await Promise.all(steps.map(x => loaded(x.path)));
  return (
    <>
      {steps.map((x, i) => (
        <Excerpt file={files[i]} line={x.line} most={9} title={x.label} note={tiers[x.label]} />
      ))}
      <p class="lead">
        {project === 'linux' ? 'A syscall aqui é ' : 'O bytecode aqui é '}
        <a href={symbolURL(name)}>{name}</a>. A página dele mostra o caminho completo e os usos.
      </p>
    </>
  );
}

async function pick(project: ProjectName, name: string, button: HTMLElement) {
  sessionStorage.setItem(journeyKey(project), name);
  const visit = visiting(),
    body = await journey(name);
  const chosen = () => !stale(visit) && sessionStorage.getItem(journeyKey(project)) === name;
  if (!chosen()) return;
  swap(() => {
    if (!chosen()) return;
    $('journey')?.replaceChildren(body);
    markTiers(name);
    $('expression')?.replaceChildren(button.querySelector('strong')?.textContent ?? '');
    for (const x of document.querySelectorAll('[data-journey]')) x.setAttribute('aria-pressed', String(x === button));
  }, 'journey');
}

const Stages = ({ project }: { project: ProjectName }) => (
  <div class="parts">
    {STAGES_OF[project].map(([stage, what, files]) => (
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
);

const ProjectHome = ({ project, code, name, body }: { project: ProjectName; code: string; name: string; body: Node }) => (
  <>
    <section id="hero">
      <v8-art aria-hidden="true" data-shape={project}>
        <canvas />
      </v8-art>
      <h1>
        O que o {PROJECTS[project].title}
        <br />
        faz com
        <br />
        <span id="expression">{code}</span>
        <i class="caret" />
      </h1>
      <p class="lead">{LEADS[project]}</p>
      <ul id="menu">
        {journeysOf(project).map(([js, n]) => (
          <li>
            <button type="button" data-journey={n} aria-pressed={n === name} onClick={e => pick(project, n, e.currentTarget)}>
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
    <Stages project={project} />
  </>
);

const Product = ({ project }: { project: Project }) => {
  const files = repo.files.filter(f => f.startsWith(`${project.name}/`)).length;
  return (
    <a class="product" href={`/${project.name}`}>
      <v8-art aria-hidden="true" data-shape={project.name}>
        <canvas />
      </v8-art>
      <h2>{project.title}</h2>
      <p>{project.about}</p>
      <dl>
        <div>
          <dt>Arquivos</dt>
          <dd>{files.toLocaleString('pt-BR')}</dd>
        </div>
        <div>
          <dt>{project.indexTitle}</dt>
          <dd>{repo.entries[project.name].length.toLocaleString('pt-BR')}</dd>
        </div>
        <div>
          <dt>Commit</dt>
          <dd>{(repo.heads[project.name] ?? '').slice(0, 9)}</dd>
        </div>
      </dl>
    </a>
  );
};

const Chooser = () => (
  <>
    <h1>exodon</h1>
    <p class="lead">Leia o código-fonte de dois sistemas grandes, com cada nome ligado à sua definição. Escolha por onde começar.</p>
    <div class="products">
      {Object.values(PROJECTS).map(project => (
        <Product project={project} />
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
  await booted;
  if (stale(visit)) return;
  return swap(() => {
    if (stale(visit)) return;
    revealHome();
    page(<Chooser />, '', top);
  });
}

export async function projectHome(project: ProjectName, top?: number) {
  const visit = begin();
  const list = journeysOf(project);
  const [code, name] = list.find(j => j[1] === sessionStorage.getItem(journeyKey(project))) ?? list[0];
  const [body] = await Promise.all([journey(name), booted]);
  if (stale(visit)) return;
  return swap(() => {
    if (stale(visit)) return;
    revealHome();
    page(<ProjectHome project={project} code={code} name={name} body={body} />, PROJECTS[project].title, top);
    markTiers(name);
  });
}
