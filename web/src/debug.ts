import { ESSENTIALS } from './data/essentials.ts';
import { JOURNEYS, STAGES } from './data/stages.ts';
import { getJSON } from './model/api.ts';
import { essentials, weights } from './model/relevance.ts';
import { home } from './pages/home.tsx';
import { symbol } from './pages/symbol.tsx';
import { blocks, code, draw, isDead, LINE, lineAt, lineStart, lineText } from './reader/code.ts';
import { rowOf } from './reader/fold.ts';
import { go, route, visit } from './router.tsx';
import { opened, ROW, tree } from './sidebar/tree.ts';
import { marked, repo, view } from './state.ts';
import { $ } from './ui/dom.ts';

const app = {
  get set() {
    return repo.set;
  },
  get files() {
    return repo.files;
  },
  get marks() {
    return marked.peek().steps;
  },
};

const exposed = () => ({
  app,
  view,
  tree,
  opened,
  essentials,
  weights,
  STAGES,
  ESSENTIALS,
  JOURNEYS,
  ROW,
  LINE,
  blocks,
  code,
  draw,
  lineAt,
  lineStart,
  lineText,
  isDead,
  rowOf,
  go,
  visit,
  route,
  home,
  symbol,
  getJSON,
  $,
});

export type Exposed = ReturnType<typeof exposed>;

export function exposeForTests() {
  Object.assign(window, exposed());
}
