import type { Exposed } from '../../web/src/debug.ts';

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
  var rowOf: Exposed['rowOf'];
  var lineText: Exposed['lineText'];
  var go: Exposed['go'];
  var visit: Exposed['visit'];
  var route: Exposed['route'];
  var home: Exposed['home'];
  var symbol: Exposed['symbol'];
  var getJSON: Exposed['getJSON'];
  var $: Exposed['$'];
}
