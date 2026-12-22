import { familiesOf, sizeOf } from '../model/files.ts';
import { loaded } from '../model/source.ts';
import { lineStart, lineText, paint } from '../reader/code.ts';
import { entriesOf } from '../reader/outline.ts';
import { dirs } from '../state.ts';
import { $, baseName, escapeHTML, urlOf } from '../ui/dom.ts';
import { count } from '../ui/format.ts';
import { FOLDER_ICONS, fileIcon, icon } from '../ui/icons.tsx';

let peeked = 0;

export async function peek(a: HTMLAnchorElement | undefined) {
  const host = $('peek'),
    turn = ++peeked;
  if (!host) return;
  if (!a) return host.replaceChildren();
  const path = decodeURIComponent(a.pathname).slice(1),
    range = /^#L(\d+)(?:-L(\d+))?/.exec(a.hash);
  if (path.endsWith('/')) {
    const d = dirs().get(path.slice(0, -1));
    if (!d) return host.replaceChildren();
    host.innerHTML = `<p><b>${escapeHTML(path.slice(0, -1))}</b><span>${count(sizeOf(path.slice(0, -1)), 'arquivo', 'arquivos')}</span></p><ul>${d.dirs.map(x => `<li><a href="/${escapeHTML(x)}/">${icon(FOLDER_ICONS[x] || 'folder')}${escapeHTML(baseName(x))}</a></li>`).join('')}${familiesOf(
      d.files,
    )
      .map(x => `<li><a href="${urlOf(x.path)}">${x.files.length > 1 ? icon('pair') : fileIcon(x.path)}${escapeHTML(x.label)}</a></li>`)
      .slice(0, 60)
      .join('')}</ul>`;
    return;
  }
  const file = await loaded(path).catch(() => null);
  if (!file || turn !== peeked || !host.isConnected) return;
  const total = file.lines.length,
    line = Math.min(+(range?.[1] ?? 1) || 1, total),
    end = Math.min(+(range?.[2] ?? line) || line, total);
  const start = range ? line - 8 : (entriesOf(file).find(s => s.kind !== 'macro')?.line || 1) - 3;
  const from = Math.max(1, Math.min(start, total - 26)),
    to = Math.min(total, from + 26);
  const at = range && entriesOf(file).findLast(s => s.line <= line && s.end >= line && s.end > s.line);
  host.innerHTML = `<p><b>${escapeHTML(at?.name || baseName(path))}</b><span>${!range ? count(total, 'linha', 'linhas') : `${+range[1] > total ? 'o arquivo termina na linha' : 'linha'} ${line.toLocaleString('pt-BR')} de ${total.toLocaleString('pt-BR')}`}</span></p><pre>${Array.from(
    { length: to - from + 1 },
    (_, i) => {
      const n = from + i,
        start = lineStart(file, n);
      return `<a href="${urlOf(path, n)}"${range && n >= line && n <= end ? ' class="aim"' : ''}><span>${n}</span>${paint(file, start, start + lineText(file, n).length)}</a>`;
    },
  ).join('')}</pre>`;
}
