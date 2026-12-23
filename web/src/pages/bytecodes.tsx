import { current, type Project } from '../project.ts';
import { booted } from '../boot.ts';
import { COPY } from '../data/copy.ts';
import { FAMILIES_OF } from '../data/stages.ts';
import { begin, repo, stale } from '../state.ts';
import { symbolURL } from '../ui/format.ts';
import { page, swap } from '../ui/page.ts';

const Family = ({ title, names }: { title: string; names: string[] }) => (
  <>
    <h2>{title}</h2>
    <ul class="names">
      {names.map(n => (
        <li>
          <a href={symbolURL(n)}>{n}</a>
        </li>
      ))}
    </ul>
  </>
);

const Bytecodes = ({ project: { name, indexTitle }, groups }: { project: Project; groups: Map<string, string[]> }) => {
  return (
    <>
      <h1>{indexTitle}</h1>
      <p class="lead">{COPY[name].index}</p>
      {FAMILIES_OF[name].map(([title]) => {
        const names = groups.get(title);
        return names && <Family title={title} names={names} />;
      })}
    </>
  );
};

export async function bytecodes(top?: number) {
  const visit = begin();
  await booted;
  if (stale(visit)) return;
  const project = current();
  const { name } = project;
  const usual = repo.entries[name].map(([n]) => n).filter(COPY[name].usual);
  const familyOf = (n: string) => FAMILIES_OF[name].find(([, re]) => re.test(n))?.[0] ?? 'Outros';
  const groups = Map.groupBy(usual, familyOf);
  return swap(() => !stale(visit) && page(<Bytecodes project={project} groups={groups} />, project.indexTitle, top));
}
