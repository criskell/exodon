import type { Located, Run } from '../types.ts';
import { escapeHTML, urlOf } from '../ui/dom.ts';
import { symbolURL } from '../ui/format.ts';

const nameLink = (name: string, at: Located, cls = '') =>
  `<a data-name="${name}"${cls ? ` class="${cls}"` : ''} href="${at.path === 'v8/src/interpreter/bytecodes.h' ? symbolURL(name) : urlOf(at.path, at.line)}">${name}</a>`;

const linkNames = (text: string, run: Run) => escapeHTML(text).replace(/\b[A-Z][A-Za-z0-9_]*\b/g, w => (run.names[w] ? nameLink(w, run.names[w]) : w));

const OP = /^\s*(?:\d+ [SE]> )?\s*0x[0-9a-f]+ @\s*(\d+) : (?:[0-9a-f]{2} )*\s*([A-Z]\w*)((?:\.\w+)*)(.*)$/;

export function bytecodeHTML(text: string, run: Run) {
  return text
    .split('\n')
    .flatMap(line => {
      const m = OP.exec(line);
      if (!m) return [];
      const [, offset, op, wide, rest] = m,
        at = run.names[op];
      const name = at ? nameLink(op, at, 'lab-op') : `<a data-name="${op}" class="lab-op" href="${symbolURL(op)}">${op}</a>`;
      return [`<span class="lab-row"><i>${offset.padStart(4)}</i>${name}${escapeHTML(wide)}${linkNames(rest.replace(/,?\s*(?:EmbeddedFeedback|FBV)\[[^\]]*\]/g, ''), run)}</span>`];
    })
    .join('');
}

export const codeHTML = (text: string, run: Run) =>
  text
    .split('\n')
    .map(line => `<span class="lab-row">${linkNames(line, run)}</span>`)
    .join('');
