import { ESSENTIALS } from './data/essentials.ts';
import { JOURNEYS, STAGES } from './data/stages.ts';
import { getJSON } from './model/api.ts';
import { essentials, weights } from './model/relevance.ts';
import { home } from './pages/home.tsx';
import { symbol } from './pages/symbol.tsx';
import { blocks, code, draw, isDead, LINE, lineAt, lineStart, lineText } from './reader/code.ts';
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
  go,
  visit,
  route,
  home,
  symbol,
  getJSON,
  $,
});

export type Exposed = ReturnType<typeof exposed>;

declare global {
  var app: Exposed['app'];
  var view: Exposed['view'];
  var tree: Exposed['tree'];
  var opened: Exposed['opened'];
  var essentials: Exposed['essentials'];
  var weights: Exposed['weights'];
  var STAGES: Exposed['STAGES'];
  var ESSENTIALS: Exposed['ESSENTIALS'];
  var JOURNEYS: Exposed['JOURNEYS'];
  var ROW: Exposed['ROW'];
  var LINE: Exposed['LINE'];
  var blocks: Exposed['blocks'];
  var code: Exposed['code'];
  var draw: Exposed['draw'];
  var lineAt: Exposed['lineAt'];
  var lineStart: Exposed['lineStart'];
  var isDead: Exposed['isDead'];
  var lineText: Exposed['lineText'];
  var go: Exposed['go'];
  var visit: Exposed['visit'];
  var route: Exposed['route'];
  var home: Exposed['home'];
  var symbol: Exposed['symbol'];
  var getJSON: Exposed['getJSON'];
  var $: Exposed['$'];
}

export function exposeForTests() {
  Object.assign(window, exposed());
}
