import { ESSENTIALS } from './data/essentials.ts';
import { JOURNEYS, STAGES } from './data/stages.ts';
import { getJSON } from './model/api.ts';
import { essentials, weights } from './model/relevance.ts';
import { home } from './pages/home.tsx';
import { symbol } from './pages/symbol.tsx';
import { LINE, blocks, code, draw, lineAt, lineStart, lineText } from './reader/code.ts';
import { go, route, visit } from './router.tsx';
import { ROW, opened, tree } from './sidebar/tree.ts';
import { marked, repo, view } from './state.ts';
import { $ } from './ui/dom.ts';

export function exposeForTests() {
  const app = {
    get set() { return repo.set; },
    get files() { return repo.files; },
    get marks() { return marked.peek().steps; },
  };
  Object.assign(window, { app, view, tree, opened, essentials, weights, STAGES, ESSENTIALS, JOURNEYS, ROW, LINE, blocks, code, draw, lineAt, lineStart, lineText, go, visit, route, home, symbol, getJSON, $ });
}
