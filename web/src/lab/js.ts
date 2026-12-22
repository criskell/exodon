import { escapeHTML } from '../ui/dom.ts';

const WORDS = new Set(
  'async await break case catch class const continue debugger default delete do else export extends false finally for function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while with yield'.split(
    ' ',
  ),
);

const TOKEN =
  /(\/\/.*)|(\/\*[\s\S]*?(?:\*\/|$))|("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|`(?:[^`\\]|\\.)*`?)|(\b\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?n?\b|\b0x[\da-f]+\b)|([A-Za-z_$][\w$]*)(?=\s*\()|([A-Za-z_$][\w$]*)/gi;

export function highlight(line: string) {
  let html = '',
    at = 0,
    after = '';
  for (const m of line.matchAll(TOKEN)) {
    html += escapeHTML(line.slice(at, m.index));
    const [text, note, block, str, num, call, word] = m;
    const cls = note || block ? 3 : str ? 2 : num ? 4 : WORDS.has(text) ? 1 : call || after === 'function' ? 7 : word && /^[A-Z]/.test(word) ? 6 : 0;
    html += cls ? `<i class="t${cls}">${escapeHTML(text)}</i>` : escapeHTML(text);
    if (word || call) after = text;
    at = m.index + text.length;
  }
  return html + escapeHTML(line.slice(at));
}
