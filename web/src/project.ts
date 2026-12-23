export type ProjectName = 'v8' | 'linux';

export interface Project {
  name: ProjectName;
  title: string;
  about: string;
  github: string;
  mainArch: string;
  indexPage: string;
  indexTitle: string;
  core: string[];
  tests: string[];
}

export const PROJECTS: Record<ProjectName, Project> = {
  v8: {
    name: 'v8',
    title: 'V8',
    about: 'O motor de JavaScript e WebAssembly do Chrome e do Node.js: parser, interpretador, compiladores e heap.',
    github: 'v8/v8',
    mainArch: 'x64',
    indexPage: 'bytecodes',
    indexTitle: 'Bytecodes',
    core: ['src/', 'include/'],
    tests: ['test/'],
  },
  linux: {
    name: 'linux',
    title: 'Linux',
    about: 'O kernel: syscalls, escalonador, memória, sistemas de arquivos, rede e drivers.',
    github: 'torvalds/linux',
    mainArch: 'x86',
    indexPage: 'syscalls',
    indexTitle: 'Syscalls',
    core: ['kernel/', 'mm/', 'fs/', 'include/linux/', 'net/', 'block/', 'arch/x86/'],
    tests: ['tools/testing/'],
  },
};

const NAMES: readonly ProjectName[] = ['v8', 'linux'];
const LAB_PAGES = ['run', 'lab'];
const PAGE_OWNERS = new Map<string, ProjectName>([...NAMES.map(name => [PROJECTS[name].indexPage, name] as const), ...LAB_PAGES.map(page => [page, 'v8'] as const)]);

export const isIndexPage = (path: string) => NAMES.some(name => PROJECTS[name].indexPage === path);
export const isLabPage = (path: string) => LAB_PAGES.includes(path);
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

export const ownerOf = (path: string): ProjectName | undefined => {
  const name = firstPart(path);
  return PAGE_OWNERS.get(path) ?? (isProjectName(name) ? name : undefined);
};

export const current = () => PROJECTS[ownerOf(decodeURIComponent(location.pathname).slice(1)) ?? 'v8'];

export function pathInLink(text: string) {
  const path = /(?:\/blob\/[^/]+\/|\+\/[^:]+:(?:v8\/)?)([\w./+-]+)/.exec(text)?.[1];
  return path && under(text.includes(PROJECTS.linux.github) ? 'linux' : 'v8', path);
}

export const isPage = (path: string) => !path || path === 'search' || isProjectName(path) || PAGE_OWNERS.has(path) || path.startsWith('symbol/') || path.endsWith('/');

const within = (dirs: string[], path: string) => dirs.some(dir => inner(path).startsWith(dir));
export const isTestPath = (path: string) => within(projectOf(path).tests, path);

const OTHER_ARCH = /(^|[/_.-])(arm|arm64|ia32|riscv|riscv32|riscv64|loong64|mips64|ppc|s390)([/_.-]|$)/;
export const priorOf = (low: string) => {
  const { core } = projectOf(low);
  return -low.length / 4 + (within(core, low) ? 60 : 0) - (isTestPath(low) ? 60 : 0) - (OTHER_ARCH.test(low) ? 30 : 0);
};

export const headToken = (heads: Record<string, string>) =>
  Object.entries(heads)
    .map(([name, hash]) => `${name}@${hash}`)
    .join(' ');

export const commitURL = (hash: string, path: string) => `https://github.com/${projectOf(path).github}/commit/${hash}`;
