import { query } from '../model/api.ts';
import type { Params } from '../types.ts';
import { escapeHTML } from './dom.ts';

export const FOREIGN = /^(arm|arm64|ia32|riscv|loong64|mips64|ppc|s390|powerpc|loongarch|mips|sparc|alpha|arc|csky|hexagon|m68k|microblaze|nios2|openrisc|parisc|sh|um|xtensa)$/;
export const symbolURL = (name: string, at?: Params) => `/symbol/${encodeURIComponent(name)}${at ? `?${query(at)}` : ''}`;
export const count = (n: number, one: string, many: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
export const crumbs = (path: string) => {
  const parts = path.split('/').filter(Boolean);
  return parts
    .slice(0, -1)
    .map((p, i) => `<a href="/${escapeHTML(parts.slice(0, i + 1).join('/'))}/">${escapeHTML(p)}</a>`)
    .join('<s>/</s>');
};
