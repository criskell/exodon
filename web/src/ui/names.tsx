import type { Pair } from '../types.ts';
import { baseName, dirName, escapeHTML, urlOf } from './dom.ts';

export const TINTS: Record<string, string> = { cc: 'cc', cpp: 'cc', c: 'cc', h: 'h', tq: 'tq' };
export const tintOf = (name: string) => TINTS[name.slice(name.lastIndexOf('.') + 1)] || 'other';
export const extLinks = (files: Pair[], but = '') =>
  files
    .filter(f => f[1] !== but)
    .map(([ext, p]) => `<a class="ext-${tintOf(p)}" href="${urlOf(p)}">${ext}</a>`)
    .join('');
export const tinted = (name: string) => {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? `${escapeHTML(name.slice(0, dot))}<i class="ext-${tintOf(name)}">${escapeHTML(name.slice(dot))}</i>` : escapeHTML(name);
};
export const prefixed = (label: string, path: string) => {
  const prefix = `${baseName(dirName(path).slice(0, -1))}-`;
  return label.startsWith(prefix) ? `<em>${escapeHTML(prefix)}</em>${tinted(label.slice(prefix.length))}` : tinted(label);
};

export const Tinted = ({ name }: { name: string }) => {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? (
    <>
      {name.slice(0, dot)}
      <i class={`ext-${tintOf(name)}`}>{name.slice(dot)}</i>
    </>
  ) : (
    <>{name}</>
  );
};

export const ExtLinks = ({ files, but = '' }: { files: Pair[]; but?: string }) => (
  <>
    {files
      .filter(f => f[1] !== but)
      .map(([ext, p]) => (
        <a class={`ext-${tintOf(p)}`} href={urlOf(p)}>
          {ext}
        </a>
      ))}
  </>
);
