export type ProjectName = 'v8' | 'linux';

export interface Project {
  name: ProjectName;
  title: string;
  github: string;
  mainArch: string;
  indexPage: string;
  indexTitle: string;
}

export const PROJECTS: Record<ProjectName, Project> = {
  v8: { name: 'v8', title: 'V8', github: 'v8/v8', mainArch: 'x64', indexPage: 'bytecodes', indexTitle: 'Bytecodes' },
  linux: { name: 'linux', title: 'Linux', github: 'torvalds/linux', mainArch: 'x86', indexPage: 'syscalls', indexTitle: 'Syscalls' },
};

const NAMES: readonly ProjectName[] = ['v8', 'linux'];
const PAGE_OWNERS = new Map<string, ProjectName>([
  ['bytecodes', 'v8'],
  ['run', 'v8'],
  ['lab', 'v8'],
  ['syscalls', 'linux'],
]);

export const isProjectName = (name: string): name is ProjectName => NAMES.some(known => known === name);
const firstPart = (path: string) => path.split('/', 1)[0];

export const projectOf = (path: string): Project => {
  const name = firstPart(path);
  return isProjectName(name) ? PROJECTS[name] : PROJECTS.v8;
};
export const inner = (path: string) => (isProjectName(firstPart(path)) ? path.slice(firstPart(path).length + 1) : path);
export const under = (name: ProjectName, path: string) => `${name}/${path}`;

export function underKeys<T>(name: ProjectName, record: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.entries(record).map(([k, v]) => [under(name, k), v]));
}

export const projectAt = (path: string): Project => {
  const owner = PAGE_OWNERS.get(path);
  return owner ? PROJECTS[owner] : projectOf(path);
};

export const current = () => projectAt(decodeURIComponent(location.pathname).slice(1));

export const headToken = (heads: Record<string, string>) =>
  Object.entries(heads)
    .map(([name, hash]) => `${name}@${hash}`)
    .join(' ');

export const commitURL = (hash: string, path: string) => `https://github.com/${projectOf(path).github}/commit/${hash}`;
