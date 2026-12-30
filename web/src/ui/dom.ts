interface Elements {
  rail: HTMLElement;
  spot: HTMLElement;
  home: HTMLAnchorElement;
  toggle: HTMLButtonElement;
  stages: HTMLDivElement;
  'all-bytecodes': HTMLAnchorElement;
  theme: HTMLButtonElement;
  side: HTMLElement;
  top: HTMLFormElement;
  q: HTMLInputElement;
  tree: HTMLDivElement;
  tracked: HTMLParagraphElement;
  head: HTMLSpanElement;
  'tree-order': HTMLDivElement;
  help: HTMLButtonElement;
  shade: HTMLDivElement;
  main: HTMLDivElement;
  place: HTMLSpanElement;
  title: HTMLDivElement;
  name: HTMLElement;
  variants: HTMLDivElement;
  crumbs: HTMLElement;
  percent: HTMLButtonElement;
  tools: HTMLDivElement;
  map: HTMLCanvasElement;
  read: HTMLElement;
  page: HTMLElement;
  file: HTMLElement;
  column: HTMLDivElement;
  sticky: HTMLDivElement;
  code: HTMLDivElement;
  canvas: HTMLDivElement;
  'outline-filter': HTMLInputElement;
  outline: HTMLDivElement;
  refs: HTMLElement;
  calls: HTMLElement;
  'rev-bar': HTMLDivElement;
  log: HTMLElement;
  find: HTMLFormElement;
  jump: HTMLFormElement;
  'jump-input': HTMLInputElement;
  'jump-at': HTMLSpanElement;
  'find-input': HTMLInputElement;
  'find-count': HTMLSpanElement;
  'find-prev': HTMLButtonElement;
  'find-close': HTMLButtonElement;
  keys: HTMLDialogElement;
  card: HTMLDivElement;
  tip: HTMLOutputElement;
  row: HTMLDivElement;
  trunk: HTMLDivElement;
  pill: HTMLDivElement;
}

interface Drawn {
  asked: HTMLElement;
  found: HTMLDivElement;
  options: HTMLFormElement;
  status: HTMLElement;
  spread: HTMLElement;
  lines: HTMLDivElement;
  peek: HTMLDivElement;
  listing: HTMLUListElement;
  journey: HTMLDivElement;
  expression: HTMLSpanElement;
  hero: HTMLElement;
  within: HTMLAnchorElement;
  copy: HTMLButtonElement;
  arch: HTMLSelectElement;
  's-path': HTMLInputElement;
  'lab-code': HTMLTextAreaElement;
  'uses-filter': HTMLInputElement;
  'lab-lines': HTMLPreElement;
  'lab-paint': HTMLPreElement;
  'lab-print': HTMLPreElement;
  'lab-time': HTMLSpanElement;
  'lab-toc': HTMLOListElement;
  lab: HTMLDivElement;
  'lab-out': HTMLDivElement;
  'lab-run': HTMLButtonElement;
  's-within': HTMLInputElement;
  's-syntax': HTMLParagraphElement;
  's-only': HTMLDivElement;
  's-re': HTMLInputElement;
  's-case': HTMLInputElement;
  's-tests': HTMLInputElement;
  everywhere: HTMLInputElement;
}

export function $<K extends keyof Elements>(id: K): Elements[K];
export function $<K extends keyof Drawn>(id: K): Drawn[K] | null;
export function $(id: string): HTMLElement | null {
  return document.getElementById(id);
}

export const closest = <T extends Element = HTMLElement>(e: Event | Element | null, selector: string): T | null => {
  const node = e instanceof Event ? e.target : e;
  return node instanceof Element ? node.closest<T>(selector) : null;
};

export const escapeHTML = (s: string) => s.replace(/[&<>"]/g, c => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : '&quot;'));
export const baseName = (p: string) => p.slice(p.lastIndexOf('/') + 1);
export const dirName = (p: string) => p.slice(0, p.lastIndexOf('/') + 1);
export const urlOf = (path: string, line?: number) => `/${path.split('/').map(encodeURIComponent).join('/')}${line ? `#L${line}` : ''}`;
