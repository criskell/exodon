import { query } from '../model/api.ts';
import type { Params } from '../types.ts';
import { escapeHTML } from './dom.ts';

export const FOREIGN = /^(arm|arm64|ia32|riscv|loong64|mips64|ppc|s390)$/;
export const symbolURL = (name: string, at?: Params) => '/symbol/' + encodeURIComponent(name) + (at ? '?' + query(at) : '');
export const count = (n: number, one: string, many: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
export const crumbs = (path: string) => {
  const parts = path.split('/').filter(Boolean);
  return ['v8', ...parts.slice(0, -1)].map((p, i) => `<a href="/${i ? escapeHTML(parts.slice(0, i).join('/')) + '/' : ''}">${escapeHTML(p)}</a>`).join('<s>/</s>');
};
