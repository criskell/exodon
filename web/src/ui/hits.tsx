import type { Hit as Found, HitFile } from '../types.ts';
import { baseName, dirName, urlOf } from './dom.ts';
import { count } from './format.ts';

export const Hit = ({ path, hit: [line, col, len, text] }: { path: string; hit: Found }) => {
  const cut = Math.max(Math.min(col, text.length - text.trimStart().length), col - 60),
    s = text.slice(cut).trimEnd(),
    at = col - cut;
  return (
    <a class="hit" href={urlOf(path, line)}>
      <span>{line}</span>
      <code>
        {s.slice(0, at)}
        <mark>{s.slice(at, at + len)}</mark>
        {s.slice(at + len)}
      </code>
    </a>
  );
};

export const HitGroup = ({ file }: { file: HitFile }) => (
  <div class="hits">
    <h4>
      <a href={urlOf(file.path)}>{baseName(file.path)}</a> <span>{dirName(file.path).slice(0, -1)}</span>
      <b>{file.hits.length}</b>
    </h4>
    {file.hits.map(hit => (
      <Hit path={file.path} hit={hit} />
    ))}
  </div>
);

export function Hits({ files, limit, layered }: { files: HitFile[]; limit: number; layered: boolean }): Node {
  const out: Node[] = [];
  let n = 0,
    i = 0,
    layer = '';
  for (; i < files.length && n < limit; i++) {
    if (layered && files[i].layer !== layer) out.push(<h3>{(layer = files[i].layer)}</h3>);
    out.push(<HitGroup file={files[i]} />);
    n += files[i].hits.length;
  }
  const rest = files.slice(i);
  return (
    <>
      {out}
      {rest.length > 0 && (
        <button type="button" id="more" onClick={e => e.currentTarget.replaceWith(<Hits files={rest} limit={1000} layered={layered} />)}>
          Mostrar mais {count(rest.length, 'arquivo', 'arquivos')}
        </button>
      )}
    </>
  );
}
