import type { SourceFile } from '../types.ts';
import { urlOf } from '../ui/dom.ts';
import { extent, snippet } from './code.ts';

interface Props {
  file: SourceFile;
  line: number;
  most: number;
  end?: number;
  title: string;
  note?: string;
}

export function Excerpt({ file, line, most, end, title, note = '' }: Props) {
  const [from, to] = extent(file, line, end);
  if (to - from + 1 <= most + 5) most += 5;
  const rest = to - from + 1 - most;
  return (
    <figure data-path={file.path} data-line={from}>
      <figcaption>
        <b>{title}</b>
        <span>{note}</span>
      </figcaption>
      <div class="panel">
        <a class="source" href={urlOf(file.path, line)}>
          {file.path} <span>{line}</span>
        </a>
        <pre html={snippet(file, from, to, most)} />
        {rest > 0 && (
          <a class="more" href={urlOf(file.path, from)}>
            continua por mais {rest} {rest === 1 ? 'linha' : 'linhas'}
          </a>
        )}
      </div>
    </figure>
  );
}
