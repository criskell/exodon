import type { Choice } from '../types.ts';
import { baseName, dirName, urlOf } from '../ui/dom.ts';
import { fileIcon, icon } from '../ui/icons.tsx';
import type { Child } from '../ui/jsx-runtime.ts';
import { raw } from '../ui/jsx-runtime.ts';

export const KINDS: Record<string, string> = {
  function: 'função',
  class: 'classe',
  enumerator: 'valor de enum',
  member: 'campo',
  variable: 'variável',
  typedef: 'tipo',
  using: 'tipo',
  alias: 'tipo',
  type: 'tipo',
  builtin: 'builtin',
  namespace: 'namespace',
};

export function Lit({ name, q }: { name: string; q?: string }): Node {
  const low = name.toLowerCase(),
    want = (q || '').toLowerCase().replace(/\s+/g, ''),
    at = want ? low.indexOf(want) : -1;
  if (!want) return <>{name}</>;
  if (at >= 0)
    return (
      <>
        {name.slice(0, at)}
        <u>{name.slice(at, at + want.length)}</u>
        {name.slice(at + want.length)}
      </>
    );
  const parts: Child[] = [];
  let k = 0;
  for (let i = 0; i < name.length; i++) {
    const hit = k < want.length && low[i] === want[k];
    if (hit) k++;
    parts.push(hit ? <u>{name[i]}</u> : name[i]);
  }
  return k === want.length ? <>{parts}</> : <>{name}</>;
}

export const Choices = ({ items, q }: { items: Choice[]; q?: string }) => (
  <ul class="results">
    {items.map(x => (
      <li class={x.tall ? 'tall' : undefined}>
        <a href={x.href}>
          {raw(x.icon || fileIcon(x.name.replace(/:.*/, '')))}
          <b>
            <Lit name={x.name} q={q} />
          </b>{' '}
          <span>{x.note}</span>
        </a>
        {x.others && <nav>{raw(x.others)}</nav>}
      </li>
    ))}
  </ul>
);

export const symbolIcon = (kind: string) => icon(/class|struct|shape/.test(kind) ? 'cube' : /function|builtin|macro/.test(kind) ? 'code' : kind === 'bytecode' ? 'bytes' : 'hash');
export const fileChoice =
  (line: number) =>
  ({ path }: { path: string }): Choice => ({ href: urlOf(path, line), name: baseName(path), note: dirName(path).slice(0, -1) });
