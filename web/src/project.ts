export const linux = document.documentElement.dataset.project === 'linux';

export const project = linux
  ? { name: 'linux', title: 'Linux', github: 'torvalds/linux', source: 'kernel', indexPage: 'syscalls', indexTitle: 'Syscalls' }
  : { name: 'v8', title: 'V8', github: 'v8/v8', source: 'src', indexPage: 'bytecodes', indexTitle: 'Bytecodes' };

export const commitURL = (hash: string) => `https://github.com/${project.github}/commit/${hash}`;
