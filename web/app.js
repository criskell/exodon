const app = { files: [], lower: [], set: new Set(), dirs: null, head: '', bytecodes: [], visit: 0, last: '' };
const STAGES = [
  ['Parsing', 'Do texto à AST e aos escopos', ['src/parsing/scanner.h', 'src/parsing/preparser.h', 'src/parsing/parser-base.h', 'src/parsing/parser.cc', 'src/ast/ast.h', 'src/ast/scopes.cc']],
  ['Ignition', 'Gera e interpreta bytecode', ['src/interpreter/bytecodes.h', 'src/interpreter/bytecode-generator.cc', 'src/interpreter/bytecode-array-builder.cc', 'src/interpreter/interpreter-generator.cc']],
  ['Sparkplug', 'Código nativo direto do bytecode', ['src/baseline/baseline-compiler.cc', 'src/baseline/baseline-batch-compiler.cc', 'src/baseline/baseline.cc', 'src/baseline/bytecode-offset-iterator.cc']],
  ['Maglev', 'SSA rápido, guiado por feedback', ['src/maglev/maglev-graph-builder.cc', 'src/maglev/maglev-ir.h', 'src/maglev/maglev-ir.cc', 'src/maglev/maglev-compiler.cc', 'src/maglev/maglev-regalloc.cc', 'src/maglev/maglev-code-generator.cc']],
  ['TurboFan', 'Otimização pesada, com Turboshaft', ['src/compiler/pipeline.cc', 'src/compiler/js-call-reducer.cc', 'src/compiler/js-native-context-specialization.cc', 'src/compiler/turboshaft/operations.h', 'src/compiler/turboshaft/assembler.h', 'src/compiler/turboshaft/turbolev-graph-builder.cc']],
  ['Objetos', 'Maps, propriedades e elementos', ['src/objects/map.h', 'src/objects/js-objects.h', 'src/objects/js-function.h', 'src/objects/shared-function-info.h', 'src/objects/elements.cc']],
  ['Feedback e ICs', 'O que o código aprende rodando', ['src/objects/feedback-vector.h', 'src/ic/ic.cc', 'src/ic/accessor-assembler.cc', 'src/execution/tiering-manager.cc']],
  ['Builtins', 'Torque, CSA e runtime em C++', ['src/builtins/base.tq', 'src/builtins/builtins-definitions.h', 'src/builtins/array-map.tq', 'src/codegen/code-stub-assembler.cc', 'src/runtime/runtime.h']],
  ['Heap', 'Alocação e coleta de lixo', ['src/heap/heap.cc', 'src/heap/scavenger.cc', 'src/heap/mark-compact.cc', 'src/heap/concurrent-marking.cc']],
  ['Deoptimizer', 'A volta para o bytecode', ['src/deoptimizer/deoptimizer.cc', 'src/deoptimizer/translated-state.cc', 'src/deoptimizer/deoptimize-reason.h']],
];
const FAMILIES = [
  ['Saltos e controle', /^(Jump|Switch|Return|Throw|ReThrow|Suspend|Resume|Abort|ForIn|ForOf|SetPendingMessage|GetIterator)/],
  ['Chamadas', /^(Call|Construct|Invoke|TailCall|FindNonDefault|GetSuper)/],
  ['Criação', /^(Create|Clone|GetTemplate|PushContext|PopContext)/],
  ['Propriedades', /Property|Keyed|Named|Global|Lookup|InArrayLiteral|Element/],
  ['Carregar e guardar', /^(Lda|Sta|Ldar|Star|Mov|LdaModule|StaModule)/],
  ['Testes e conversões', /^(Test|To[A-Z]|TypeOf|LogicalNot)/],
  ['Aritmética e bits', /^(Add|Sub|Mul|Div|Mod|Exp|Bitwise|Shift|Inc|Dec|Negate)/],
  ['Outros', /./],
];
const KNOWN_AS = { 'src/interpreter': 'Ignition', 'src/baseline': 'Sparkplug', 'src/compiler': 'TurboFan', 'src/ic': 'inline caches', 'src/heap': 'coleta de lixo', 'src/objects': 'maps e campos', 'src/deoptimizer': 'volta ao bytecode', 'src/parsing': 'texto em AST', 'src/builtins': 'Torque e CSA' };
const JOURNEYS = [
  ['pessoa.nome', 'GetNamedProperty'],
  ['lista[i]', 'GetKeyedProperty'],
  ['a + b', 'Add'],
  ['a === b', 'TestEqualStrict'],
  ['fn(x)', 'CallUndefinedReceiver1'],
  ['{ x: 1 }', 'CreateObjectLiteral'],
];
const TIERS = {
  'Declaração': 'O bytecode e os operandos que ele recebe.',
  'Emissão': 'Onde a árvore de sintaxe vira este bytecode.',
  Ignition: 'O interpretador, a primeira vez que o código roda.',
  Sparkplug: 'Traduz o bytecode direto para código de máquina, sem otimizar.',
  Maglev: 'Otimiza rápido, usando os tipos já observados.',
  TurboFan: 'Otimiza a fundo o código mais quente.',
};
const FOREIGN = /^(arm|arm64|ia32|riscv|loong64|mips64|ppc|s390)$/;
const symbolURL = (name, at) => '/symbol/' + encodeURIComponent(name) + (at ? '?' + query(at) : '');
const count = (n, one, many) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
const crumbs = (path) => {
  const parts = path.split('/').filter(Boolean);
  return ['v8', ...parts].map((p, i) => i === parts.length ? `<b>${escapeHTML(p)}</b>` : `<a href="/${i ? escapeHTML(parts.slice(0, i).join('/')) + '/' : ''}">${escapeHTML(p)}</a>`).join(' / ');
};

function page(html, title, top, trail = `<b>${escapeHTML(title || 'Início')}</b>`) {
  $('file').hidden = $('find').hidden = true;
  view.file = null;
  $('swap').hidden = true;
  $('crumbs').innerHTML = trail;
  markTiers('');
  $('variants').innerHTML = '';
  drawSide();
  $('page').hidden = false;
  $('page').innerHTML = html;
  document.title = title ? `${title} · exodon` : 'exodon';
  scrollTo(0, top || 0);
  drawProgress();
}

function drawProgress() {
  const room = document.documentElement.scrollHeight - innerHeight, at = room > 0 ? Math.min(1, scrollY / room) : 0;
  $('read').style.transform = `scaleX(${at})`;
  $('percent').textContent = room > 0 ? Math.round(at * 100) + '%' : '';
}

function remember() {
  history.replaceState({ ...history.state, top: scrollY }, '');
}

async function go(path, line, { replace = false, top, end, response, col } = {}) {
  hideCard();
  const visit = ++app.visit;
  if (!replace) remember();
  let file;
  try {
    file = load(path, response);
    if (file instanceof Promise) file = await file;
  } catch {
    await booted;
    if (visit !== app.visit) return;
    if (app.dirs.has(path)) return directory(path, top);
    return page(`<h1>Arquivo não encontrado</h1><p>${escapeHTML(path)} não existe nesta revisão. Procure pelo nome no topo da página.</p>`, 'Não encontrado');
  }
  if (visit !== app.visit) return;
  const url = urlOf(path, line) + (end && end !== line ? '-L' + end : '');
  if (replace) history.replaceState(history.state, '', url);
  else history.pushState(null, '', url);
  if (view.file !== file) {
    $('page').hidden = $('find').hidden = true;
    $('file').hidden = false;
    view.word = '';
    drawHeader(file);
    show(file, top);
    $('outline-filter').value = '';
    drawOutline();
    document.title = `${baseName(path)} · exodon`;
    app.last = path;
    localStorage.recent = JSON.stringify([path, ...recent().filter(p => p !== path)].slice(0, 20));
    drawSide();
    revealInTree(path);
    drawProgress();
  } else if (top !== undefined) {
    scrollTo(0, top);
  }
  view.range = line ? [line, end || line] : null;
  if (line && top === undefined) reveal(line, col);
  repaintMarks();
  if (document.activeElement !== $('q') || !line) code.focus({ preventScroll: true });
}
const recent = () => JSON.parse(localStorage.recent || '[]');
const goLine = line => go(view.file.path, line);

function visit(url) {
  remember();
  history.pushState(null, '', url);
  route();
}

function route(state) {
  hideCard();
  if (innerWidth <= 900 && !document.activeElement.matches('#q')) document.documentElement.classList.remove('side');
  const path = decodeURIComponent(location.pathname).replace(/^\/(v8\/v8\/)?(blob\/[^/]+\/)?/, '');
  const range = /^#L?(\d+)(?:-L?(\d+))?/.exec(location.hash);
  const top = state?.top, params = Object.fromEntries(new URLSearchParams(location.search));
  if (path !== 'search') {
    app.searching = false;
    $('q').value = '';
  }
  if (!path) return home(top);
  if (path === 'search') return openSearch(params, top);
  if (path === 'bytecodes') return bytecodes(top);
  if (path.startsWith('symbol/')) return symbol(path.slice(7), params, top);
  if (path.endsWith('/')) return directory(path.slice(0, -1), top);
  const response = window.early?.path === path ? window.early.response : undefined;
  window.early = null;
  return go(path, range ? +range[1] : 0, { replace: true, top, end: range?.[2] ? +range[2] : 0, response });
}
addEventListener('popstate', e => route(e.state));
history.scrollRestoration = 'manual';
let saveTimer;
addEventListener('scroll', () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(remember, 200);
  hideCard();
  followOutline();
  drawProgress();
}, { passive: true });

document.addEventListener('click', e => {
  const a = e.target.closest('a');
  if (!a || a.target || e.ctrlKey || e.metaKey || e.shiftKey || a.origin !== location.origin) return;
  e.preventDefault();
  $('q').blur();
  visit(a.href);
});
const isPage = path => !path || /^(search|bytecodes|symbol\/.*|.*\/)$/.test(path);
document.addEventListener('pointerover', e => {
  const a = e.target.closest?.('a[href^="/"]');
  const path = a && !a.target && decodeURIComponent(a.pathname).slice(1);
  if (path && !isPage(path)) load(path);
});

function drawHeader(file) {
  $('crumbs').innerHTML = crumbs(file.path) + `<span>${count(file.lines.length, 'linha', 'linhas')}</span>`;
  $('swap').hidden = !file.companions.length;
  const seg = file.companions.length ? `<div class="seg">${file.companions.map(([name, path]) => path === file.path ? `<b>${name}</b>` : `<a href="${urlOf(path)}">${name}</a>`).join('')}</div>` : '';
  const arch = file.arches.length ? `<select id="arch" aria-label="Arquitetura">${file.arches.map(([name, path]) => `<option value="${escapeHTML(path)}"${path === file.path ? ' selected' : ''}>${name}</option>`).join('')}</select>` : '';
  $('variants').innerHTML = seg + arch + (app.head ? `<a class="out" href="https://github.com/v8/v8/blob/${app.head}/${escapeHTML(file.path)}" target="_blank" rel="noreferrer">GitHub</a>` : '');
}
$('variants').addEventListener('change', e => visit(urlOf(e.target.value)));

const ARCH = /^(arm|arm64|ia32|x64|riscv|loong64|mips64|ppc|s390)$/;
const HOUSEKEEPING = /^(OWNERS|DEPS|DIR_METADATA|COMMON_OWNERS)$/;
const opened = new Set(JSON.parse(sessionStorage.opened || '["src"]'));
const inside = (path, dir) => path === dir || path.startsWith(dir + '/');
app.marks = [];
function drawSide() {
  $('all-bytecodes').classList.toggle('here', location.pathname === '/bytecodes');
}

function familiesOf(paths) {
  const groups = new Map();
  for (const p of paths) {
    const [, stem, ext] = /^(.+?)((?:-inl)?\.\w+)$/.exec(baseName(p)) || [, baseName(p), ''];
    groups.has(stem) ? groups.get(stem).push([ext, p]) : groups.set(stem, [[ext, p]]);
  }
  return [...groups];
}
const mainOf = files => (files.find(f => f[0] === '.cc') || files.find(f => f[0] === '.tq') || files[0])[1];
const ROW = 30;
const CHEVRON = '<svg class="chevron" viewBox="0 0 16 16"><path d="M6 3.5 10.5 8 6 12.5"/></svg>';
const FOLDER = '<svg class="folder" viewBox="0 0 16 16"><path d="M1.75 12V3.75a1 1 0 0 1 1-1h3.1a1 1 0 0 1 .75.34L7.9 4.6h5.35a1 1 0 0 1 1 1V12a1.25 1.25 0 0 1-1.25 1.25H3A1.25 1.25 0 0 1 1.75 12z"/></svg>';
const HUES = { cc: 'blue', c: 'blue', cpp: 'blue', h: 'violet', tq: 'green', js: 'amber', mjs: 'amber', ts: 'amber', py: 'teal', gn: 'red', gni: 'red' };
function markOf(x) {
  const mine = app.marks.filter(m => x.dir ? inside(m.path, x.path) : m.path === x.path);
  const m = mine.find(m => m.label !== 'Declaração' && m.label !== 'Emissão') || mine[0];
  return m && (!x.dir || x.path !== 'src' && !opened.has(x.path)) ? `<a class="mark" href="${urlOf(m.path, m.line)}" title="${escapeHTML(app.tier)}, ${escapeHTML(m.label)}">${m.line}</a>` : '';
}
const tree = new List($('tree'), ROW, x => {
  const guides = x.depth ? `<s style="width:${x.depth * 16}px"></s>` : '', mark = markOf(x), pad = `style="padding-left:${8 + x.depth * 16}px"`;
  if (x.dir) return [opened.has(x.path) ? 'dir open' : 'dir', `<div ${pad}>${CHEVRON}${FOLDER}<span>${escapeHTML(x.label)}</span><small>${KNOWN_AS[x.path] || ''}</small>${mark}</div>${guides}`, x.path.replace('/*', '')];
  const ext = /\.(\w+)$/.exec(x.label)?.[1].toLowerCase() || '';
  return ['', `<div ${pad}><b class="${HUES[ext] || ''}">${escapeHTML(ext.slice(0, 3)) || '–'}</b><a href="${urlOf(x.path)}" tabindex="-1">${escapeHTML(x.label)}</a>${mark}</div>${guides}`, x.path];
}, (x, e, i) => {
  if (!x.dir) return e.type === 'keydown' && visit(urlOf(x.path));
  if (e.target.closest?.('a')) return;
  if (e.target.closest?.('#trunk')) return tree.host.scrollTo(0, (i - x.depth) * ROW);
  toggleFolder(x);
});
tree.pad = i => tree.items[i].depth * ROW;
$('tree').insertAdjacentHTML('afterbegin', '<div id="trunk"></div>');
const paintRows = tree.render.bind(tree);
let trunkIs;
tree.render = force => {
  paintRows(force);
  const top = tree.host.scrollTop, rows = [];
  for (let k = 0; ; k++) {
    let i = Math.floor(top / ROW) + k;
    while (tree.items[i]?.depth > k) i = tree.items[i].parent;
    const x = tree.items[i];
    if (!x?.dir || x.depth !== k || !opened.has(x.path) || i * ROW >= top + k * ROW) break;
    rows.push(i);
  }
  if (!force && trunkIs === rows.join()) return;
  trunkIs = rows.join();
  $('trunk').innerHTML = rows.map((i, k) => {
    const [cls, body, title] = tree.draw(tree.items[i], i);
    return `<div class="row ${cls}${i === tree.active ? ' on' : ''}" data-i="${i}" title="${escapeHTML(title)}" style="top:${k * ROW}px;height:${ROW}px">${body}</div>`;
  }).join('');
};
function toggleFolder(x) {
  if (!opened.delete(x.path)) opened.add(x.path);
  drawTree();
}
$('tree').addEventListener('keydown', e => {
  const x = tree.items[tree.active];
  if (!x || e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  e.preventDefault();
  const open = x.dir && opened.has(x.path), path = x.path;
  if (e.key === 'ArrowRight' ? x.dir && !open : open) {
    toggleFolder(x);
    tree.activate(tree.items.findIndex(y => y.path === path));
  } else if (e.key === 'ArrowLeft' && x.parent >= 0) tree.activate(x.parent);
});
function drawTree() {
  if (!app.dirs) return;
  sessionStorage.opened = JSON.stringify([...opened]);
  const items = [];
  const folder = (path, label, depth, inner) => {
    items.push({ path, label, depth, dir: true });
    if (opened.has(path)) inner();
  };
  const walk = (path, depth) => {
    const d = app.dirs.get(path);
    const dirs = depth ? d.dirs : [...d.dirs].sort((a, b) => (b === 'src') - (a === 'src') || (b === 'include') - (a === 'include'));
    const arches = dirs.filter(x => ARCH.test(baseName(x))), grouped = arches.length > 2;
    const sub = (x, deep) => folder(x, baseName(x), deep, () => walk(x, deep + 1));
    for (const x of dirs) if (!grouped || !arches.includes(x)) sub(x, depth);
    if (grouped) folder(path + '/*', 'por arquitetura', depth, () => arches.forEach(x => sub(x, depth + 1)));
    for (const f of d.files) if (f === app.at || !HOUSEKEEPING.test(baseName(f))) items.push({ path: f, depth, label: baseName(f) });
  };
  walk('', 0);
  const last = [];
  items.forEach((x, i) => {
    x.parent = x.depth ? last[x.depth - 1] : -1;
    last[x.depth] = i;
  });
  tree.set(items, items.findIndex(x => x.path === app.at), true);
}
function revealInTree(path) {
  app.at = path;
  if (!app.dirs) return;
  const parts = path.split('/');
  for (let i = 1; i < parts.length + app.dirs.has(path); i++) {
    opened.add(parts.slice(0, i).join('/'));
    if (ARCH.test(parts[i - 1])) opened.add(parts.slice(0, i - 1).join('/') + '/*');
  }
  drawTree();
  if (tree.active >= 0) tree.activate(tree.active, true);
}

const trails = new Map();
let tierTimer;
function markTiers(name) {
  if (name === app.tier) return;
  app.tier = name;
  clearTimeout(tierTimer);
  tierTimer = setTimeout(async () => {
    const steps = !name ? [] : trails.get(name) || await getJSON('symbol', { name }).then(s => s.trail?.steps || []).catch(() => []);
    if (name) trails.set(name, steps);
    if (app.tier !== name) return;
    app.marks = steps;
    $('tracked').hidden = !steps.length;
    $('tracked').innerHTML = `<a href="${symbolURL(name)}">${escapeHTML(name)}</a>`;
    tree.render(true);
  }, name ? 120 : 0);
}

function buildDirs() {
  app.dirs = new Map([['', { dirs: [], files: [] }]]);
  const dirOf = path => {
    let d = app.dirs.get(path);
    if (!d) {
      app.dirs.set(path, d = { dirs: [], files: [] });
      dirOf(path.slice(0, Math.max(0, path.lastIndexOf('/')))).dirs.push(path);
    }
    return d;
  };
  for (const f of app.files) dirOf(f.slice(0, Math.max(0, f.lastIndexOf('/')))).files.push(f);
}

function families(paths) {
  return familiesOf(paths).map(([stem, list]) => list.length === 1
    ? `<li><a href="${urlOf(list[0][1])}">${escapeHTML(stem)}<span>${list[0][0]}</span></a></li>`
    : `<li><a href="${urlOf(mainOf(list))}">${escapeHTML(stem)}</a>${list.map(([ext, p]) => ` <a href="${urlOf(p)}"><span>${ext}</span></a>`).join('')}</li>`).join('');
}
async function directory(path, top) {
  const visit = ++app.visit;
  await booted;
  if (visit !== app.visit) return;
  const d = app.dirs.get(path);
  if (!d) return page(`<h1>Pasta não encontrada</h1><p>${escapeHTML(path)} não existe nesta revisão.</p>`, 'Não encontrada');
  const stage = STAGES.find(([, , files]) => dirName(files[0]) === path + '/');
  page(`<h1>${escapeHTML(baseName(path))}</h1>
    ${stage ? `<p class="lead">${stage[1]}. Para começar: ${stage[2].filter(p => app.set.has(p)).slice(0, 3).map(p => `<a href="${urlOf(p)}">${baseName(p)}</a>`).join(', ')}.</p>` : ''}
    ${d.dirs.length ? `<ul class="names folders">${d.dirs.map(p => `<li><a href="/${escapeHTML(p)}/">${escapeHTML(baseName(p))}</a></li>`).join('')}</ul>` : ''}
    ${d.files.length ? `<ul class="names">${families(d.files)}</ul>` : ''}`, path, top, crumbs(path));
  revealInTree(path);
}

async function home(top) {
  const visit = ++app.visit;
  const [code, name] = JOURNEYS.find(j => j[1] === sessionStorage.journey) || JOURNEYS[0];
  const [body] = await Promise.all([journey(name), booted]);
  if (visit !== app.visit) return;
  revealHome();
  page(`<section id="hero">
      <v8-art aria-hidden="true"><canvas></canvas></v8-art>
      <h1>O que o V8<br>faz com<br><span id="expression">${escapeHTML(code)}</span><i class="caret"></i></h1>
      <p class="lead">Quanto mais o código roda, mais compiladores entram em cena. Escolha uma expressão e leia o trecho real de cada um deles.</p>
      <ul id="menu">${JOURNEYS.map(([js, n]) => `<li><button data-journey="${n}" aria-pressed="${n === name}"><strong>${escapeHTML(js)}</strong><span>${n}</span></button></li>`).join('')}</ul>
    </section>
    <div id="journey" class="steps">${body}</div>
    <div class="parts">${STAGES.map(([stage, what, files]) => `<section><h2><a href="/${dirName(files[0])}">${stage}</a></h2><p>${what}</p><ul>${files.filter(p => app.set.has(p)).map(p => `<li><a href="${urlOf(p)}">${baseName(p)}</a></li>`).join('')}</ul></section>`).join('')}</div>`, '', top);
  markTiers(name);
}
function revealHome() {
  app.at = '';
  tree.active = -1;
  tree.render(true);
}
async function journey(name) {
  const s = await getJSON('symbol', { name });
  const steps = (s.trail?.steps || []).filter(x => x.label in TIERS).slice(2);
  const parts = await Promise.all(steps.map(async x => [x, await load(x.path)]));
  return parts.map(([x, file]) => excerpt(file, x.line, 9, 0, x.label, TIERS[x.label])).join('') +
    `<p class="lead">O bytecode aqui é <a href="${symbolURL(name)}">${name}</a>. A página dele mostra o caminho completo e os usos.</p>`;
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-journey]');
  if (!b) return;
  const name = sessionStorage.journey = b.dataset.journey, visit = app.visit;
  const body = await journey(name);
  if (visit !== app.visit || sessionStorage.journey !== name) return;
  $('journey').innerHTML = body;
  markTiers(name);
  $('expression').textContent = b.firstChild.textContent;
  for (const x of document.querySelectorAll('[data-journey]')) x.setAttribute('aria-pressed', x === b);
});

async function bytecodes(top) {
  const visit = ++app.visit;
  await booted;
  if (visit !== app.visit) return;
  const usual = app.bytecodes.map(b => b[0]).filter(n => !/^(Star\d|DebugBreak|Wide|ExtraWide|Illegal)/.test(n));
  const groups = Map.groupBy(usual, n => FAMILIES.find(([, re]) => re.test(n))[0]);
  page(`<h1>Bytecodes</h1><p class="lead">As instruções que o Ignition executa. Cada uma leva à implementação dela em todos os compiladores.</p>
    ${FAMILIES.filter(([f]) => groups.has(f)).map(([f]) => `<h2>${f}</h2><ul class="names">${groups.get(f).map(n => `<li><a href="${symbolURL(n)}">${n}</a></li>`).join('')}</ul>`).join('')}`, 'Bytecodes', top);
}

const drawHit = (path, [line, col, len, text]) => {
  const cut = Math.max(Math.min(col, text.length - text.trimStart().length), col - 60);
  return `<a class="hit" href="${urlOf(path, line)}"><span>${line}</span><code>${markText(text.slice(cut).trimEnd(), col - cut, len)}</code></a>`;
};
const drawFile = f => `<div class="hits"><h4><a href="${urlOf(f.path)}">${escapeHTML(baseName(f.path))}</a> <span>${escapeHTML(dirName(f.path).slice(0, -1))}</span><b>${f.hits.length}</b></h4>${f.hits.map(h => drawHit(f.path, h)).join('')}</div>`;
function drawFiles(files, limit, layered) {
  let html = '', n = 0, i = 0, layer = '';
  for (; i < files.length && n < limit; i++) {
    if (layered && files[i].layer !== layer) html += `<h3>${escapeHTML(layer = files[i].layer)}</h3>`;
    html += drawFile(files[i]);
    n += files[i].hits.length;
  }
  const rest = files.slice(i);
  app.rest = { rest, layered };
  return html + (rest.length ? `<button id="more">Mostrar mais ${count(rest.length, 'arquivo', 'arquivos')}</button>` : '');
}
document.addEventListener('click', e => {
  if (e.target.id === 'more') e.target.outerHTML = drawFiles(app.rest.rest, 1000, app.rest.layered);
});

async function symbol(name, at, top) {
  const visit = ++app.visit;
  const s = await getJSON('symbol', { name, ...at }).catch(() => null);
  if (visit !== app.visit) return;
  if (!s || !s.defs.length && !s.refs.total) return page(`<h1>${escapeHTML(name)}</h1><p>Este nome não aparece no código do V8.</p>`, name);
  const all = localStorage.everywhere === '1';
  const mine = x => all || (!x.arch || x.arch === 'x64') && !x.test && !x.path.startsWith('test/');
  const steps = s.trail ? s.trail.steps.filter(x => all || !FOREIGN.test(x.note)) : [];
  const defs = s.defs.filter(mine).filter(d => !steps.some(x => x.path === d.path && x.line === d.line));
  const real = defs.filter(d => !d.decl), shown = steps.length ? [] : (real.length ? real : defs).slice(0, 3);
  const others = defs.filter(d => !shown.includes(d)).slice(0, 40);
  const get = p => Promise.resolve(load(p)).catch(() => null);
  const [stepFiles, defFiles] = await Promise.all([Promise.all(steps.map(x => get(x.path))), Promise.all(shown.map(d => get(d.path)))]);
  if (visit !== app.visit) return;
  const scope = d => d.scope.split('::').filter(x => x && !x.startsWith('__anon') && x !== 'v8' && x !== 'internal').join('::');
  const layers = [...Map.groupBy(s.refs.files.filter(mine), f => f.layer).values()].flat();
  const uses = layers.reduce((n, f) => n + f.hits.length, 0);
  page(`<h1>${escapeHTML(name)}</h1>
    <p class="lead">${s.trail ? `${escapeHTML(s.trail.title)}. Abaixo, o código de cada etapa por onde ele passa.` : s.defs.length ? `Definido em ${count(new Set(s.defs.filter(mine).map(d => d.path)).size, 'arquivo', 'arquivos')}.` : 'Sem definição no índice, só usos.'}</p>
    ${steps.length ? `<div class="steps">${steps.map((x, i) => stepFiles[i] ? excerpt(stepFiles[i], x.line, 28, 0, x.label, TIERS[x.label] || x.note) : '').join('')}</div>` : ''}
    ${shown.map((d, i) => defFiles[i] ? excerpt(defFiles[i], d.line, 28, d.end, scope(d) || d.kind) : '').join('')}
    ${others.length ? `<h2>${steps.length || shown.length ? 'Outras definições' : 'Definições'}</h2><ul class="others">${others.map(d => `<li><a href="${urlOf(d.path, d.line)}">${escapeHTML(scope(d) || d.kind)}</a>${d.decl ? ' declaração' : ''} <span>${escapeHTML(d.path)}</span></li>`).join('')}</ul>` : ''}
    <h2>${count(uses, 'uso', 'usos')}</h2>
    <label class="option"><input type="checkbox" id="everywhere"${all ? ' checked' : ''}> Incluir testes e outras arquiteturas</label>
    ${drawFiles(layers, 300, true)}`, name, top);
  const code = name.replace(/^(Visit|k)(?=[A-Z])/, '');
  if (app.bytecodes.some(b => b[0] === code)) markTiers(code);
}
document.addEventListener('change', e => {
  if (e.target.id !== 'everywhere') return;
  localStorage.everywhere = e.target.checked ? '1' : '0';
  route({ top: scrollY });
});

const outline = new List($('outline'), 28, s => [
  s.decl ? 'decl' : /^(class|struct|torque (class|struct|shape))$/.test(s.kind) ? 'type' : '',
  `<span style="padding-left:${s.depth * 12}px">${escapeHTML(s.name)}</span>` + (s.end > s.line ? `<em style="width:${Math.min(56, Math.round(Math.sqrt(s.end - s.line) * 4))}px"></em>` : ''),
  `${s.scope ? s.scope + '::' : ''}${s.name}, linha ${s.line}${s.end > s.line ? `, ${s.end - s.line + 1} linhas` : ''}`,
], s => goLine(s.line));
function drawOutline() {
  const { file } = view;
  if (!file) return;
  if (!file.entries) {
    const open = [];
    file.entries = file.outline.filter(s => s.kind !== 'namespace').map(s => {
      while (open.length && open[open.length - 1].end < s.line) open.pop();
      const last = s.scope.split('::').pop();
      const entry = { ...s, depth: Math.min(open.length, 4), owner: !open.length && /^[A-Z]/.test(last) ? last : '' };
      if (s.end > s.line) open.push(s);
      return entry;
    });
  }
  const q = $('outline-filter').value.toLowerCase();
  outline.set(q ? file.entries.filter(s => `${s.owner}::${s.name}`.toLowerCase().includes(q)).map(s => ({ ...s, depth: 0 })) : file.entries);
  followOutline();
}
$('outline-filter').addEventListener('input', drawOutline);
function followOutline() {
  if (!view.file || $('outline-filter').value) return;
  const top = (scrolled() + (innerHeight - HEAD) * .3) / LINE + 2, items = outline.items;
  let lo = 0, hi = items.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (items[mid].line <= top) lo = mid + 1; else hi = mid; }
  if (lo - 1 !== outline.active && lo) outline.activate(lo - 1, true);
  const s = items[lo - 1];
  markTiers(s && /^Visit[A-Z]/.test(s.name) ? s.name.slice(5) : s?.kind === 'handler' ? s.name : '');
}

async function follow(at, from, apart) {
  let target;
  if (at.include) {
    const path = [at.name, 'include/' + at.name, dirName(from) + at.name, 'src/' + at.name].find(p => app.set.has(p));
    if (!path) return;
    target = urlOf(path);
  } else {
    const where = { qual: at.qual, path: from, line: at.line };
    const defs = await getJSON('def', { name: at.name, ...where }).catch(() => []);
    const here = defs.find(d => d.path === from && d.line === at.line);
    const there = defs.find(d => d !== here);
    target = there && (!here || here.decl && !there.decl) ? urlOf(there.path, there.line) : symbolURL(at.name, where);
  }
  if (apart) return open(target, '_blank');
  remember();
  history.pushState(null, '', target);
  await route();
  if (!view.file || at.include) return;
  view.word = at.name;
  repaintMarks();
}

let press = null;
code.addEventListener('pointerdown', e => {
  if (e.button) return;
  view.all = false;
  press = { x: e.clientX, y: e.clientY };
  view.selecting = true;
  hideCard();
});
addEventListener('pointerup', e => {
  view.selecting = false;
  if (!press) return;
  const moved = Math.abs(e.clientX - press.x) + Math.abs(e.clientY - press.y) > 4;
  press = null;
  if (moved || !code.contains(e.target) || e.target.closest('a') || !getSelection().isCollapsed) return;
  const at = locate(e);
  if (!at) return;
  if (at.gutter) {
    const start = e.shiftKey && view.range ? view.range[0] : at.line;
    return go(view.file.path, Math.min(start, at.line), { end: Math.max(start, at.line), top: scrollY });
  }
  if (at.link || at.include) return follow(at, view.file.path, e.ctrlKey || e.metaKey);
  view.word = at.name || '';
  repaintMarks();
});

let hoverTimer, leaveTimer, hoverAt = '';
const card = $('card');
function hideCard() {
  clearTimeout(hoverTimer);
  clearTimeout(leaveTimer);
  hoverAt = '';
  card.hidden = true;
}
function leaveCard() {
  clearTimeout(hoverTimer);
  clearTimeout(leaveTimer);
  leaveTimer = setTimeout(hideCard, 160);
}
card.addEventListener('pointerenter', () => clearTimeout(leaveTimer));
card.addEventListener('pointerleave', leaveCard);
function setLink(at) {
  const next = at?.link || at?.include ? at : null;
  if (view.link?.line === next?.line && view.link?.col === next?.col) return;
  view.link = next;
  code.classList.toggle('linking', !!next);
  repaintMarks();
}
function hover(key, at, from, rect) {
  if (key === hoverAt) return clearTimeout(leaveTimer);
  if (!key) {
    if (hoverAt) { hoverAt = ''; leaveCard(); }
    return;
  }
  clearTimeout(hoverTimer);
  clearTimeout(leaveTimer);
  hoverAt = key;
  hoverTimer = setTimeout(() => showCard(at, key, from, rect()), 260);
}
code.addEventListener('pointermove', e => {
  if (view.selecting) return;
  const at = locate(e);
  setLink(at);
  hover(at?.link ? `${at.line}:${at.col}` : '', at, view.file?.path, () => {
    const r = code.getBoundingClientRect(), y = r.top + (at.line - 1) * LINE;
    return { left: r.left + view.gutter + columns(lineText(view.file, at.line), at.col) * view.char - code.scrollLeft, top: y, bottom: y + LINE };
  });
}, { passive: true });
code.addEventListener('pointerleave', () => { setLink(null); hover(''); });

const inExcerpt = el => {
  const token = el.closest?.('#page figure i:is(.t6, .t7, .t8, .t9)');
  if (!token || !/^\w+$/.test(token.textContent)) return null;
  const { path, line } = token.closest('figure').dataset;
  const r = document.createRange();
  r.setStart(token.closest('pre'), 0);
  r.setEndBefore(token);
  const before = r.toString();
  return { token, path, at: { name: token.textContent, line: +line + before.split('\n').length - 1, qual: /(\w+)(?:<[^<>]*>)?::$/.exec(before)?.[1] || '' } };
};
$('page').addEventListener('click', e => {
  const x = getSelection().isCollapsed && inExcerpt(e.target);
  if (x) follow(x.at, x.path, e.ctrlKey || e.metaKey);
});
$('page').addEventListener('pointerover', e => {
  const x = inExcerpt(e.target);
  hover(x ? `${x.path}:${x.at.line}:${x.at.name}` : '', x?.at, x?.path, () => x.token.getBoundingClientRect());
});

async function showCard(at, key, from, r) {
  const defs = await getJSON('def', { name: at.name, qual: at.qual, path: from, line: at.line }).catch(() => []);
  const d = defs.find(d => d.path !== from || d.line !== at.line);
  if (!d || hoverAt !== key) return;
  const file = await load(d.path);
  if (hoverAt !== key) return;
  card.innerHTML = `<pre>${snippet(file, d.line, extent(file, d.line, d.end)[1], 12)}</pre><p><a href="${urlOf(d.path, d.line)}">${escapeHTML(d.path)}</a><a href="${symbolURL(at.name, { qual: at.qual, path: from, line: at.line })}">Ver usos</a></p>`;
  card.hidden = false;
  card.style.left = Math.max(12, Math.min(r.left - 16, innerWidth - card.offsetWidth - 12)) + 'px';
  card.style.top = (r.bottom + 4 + card.offsetHeight < innerHeight ? r.bottom + 4 : Math.max(HEAD, r.top - card.offsetHeight - 4)) + 'px';
}

function updateFind(step = 0) {
  const total = view.found.length;
  if (total) {
    if (step) view.foundNow = (view.foundNow + step + total) % total;
    else {
      const from = lineStart(view.file, Math.min(view.file.lines.length, Math.max(1, Math.floor(scrolled() / LINE) + 1)));
      view.foundNow = Math.max(0, view.found.findIndex(f => f[0] >= from));
    }
    const at = view.found[view.foundNow][0], n = lineAt(view.file, at);
    reveal(n, at - lineStart(view.file, n));
  }
  $('find-count').textContent = $('find-input').value ? total ? `${view.foundNow + 1} de ${total}` : 'Nada' : '';
  repaintMarks();
}
function openFind() {
  const selected = getSelection().toString();
  $('find').hidden = false;
  if (selected && !selected.includes('\n')) $('find-input').value = selected;
  $('find-input').select();
  findAll($('find-input').value);
  updateFind();
}
function closeFind() {
  $('find').hidden = true;
  findAll('');
  repaintMarks();
  code.focus({ preventScroll: true });
}
$('find-input').addEventListener('input', () => { findAll($('find-input').value); updateFind(); });
$('find-input').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); updateFind(e.shiftKey ? -1 : 1); } });
$('find').addEventListener('submit', e => { e.preventDefault(); updateFind(1); });
$('find-prev').onclick = () => updateFind(-1);
$('find-close').onclick = closeFind;

function scoreFile(q, i) {
  const path = app.files[i], low = app.lower[i];
  if (q.length > low.length) return -1;
  const at = low.lastIndexOf(q), base = low.lastIndexOf('/') + 1;
  let n = -path.length / 4 + (low.startsWith('src/') || low.startsWith('include/') ? 60 : 0) - (low.startsWith('test/') ? 60 : 0);
  if (/(^|[/_.-])(arm|arm64|ia32|riscv|riscv32|riscv64|loong64|mips64|ppc|s390)([/_.-]|$)/.test(low)) n -= 30;
  if (at >= 0) return n + 400 + (at === base ? 200 : at > base ? 100 : 0);
  let j = q.length - 1, last = -2;
  for (let k = low.length - 1; k >= 0 && j >= 0; k--) {
    if (low[k] !== q[j]) continue;
    n += k === base || /[/_.-]/.test(low[k - 1]) ? 14 : last === k + 1 ? 8 : -4;
    last = k;
    j--;
  }
  return j >= 0 || n < 40 ? -1 : n + 100;
}
function matchFiles(q, limit) {
  const hits = [];
  q = q.toLowerCase().replace(/\s+/g, '');
  for (let i = 0; i < app.files.length; i++) {
    const n = scoreFile(q, i);
    if (n >= 0) hits.push([n, i]);
  }
  return hits.sort((a, b) => b[0] - a[0]).slice(0, limit).map(([, i]) => ({ path: app.files[i], file: true }));
}


let searchAbort;
const searchParams = () => ({ q: $('q').value, path: $('s-path')?.value, re: $('s-re')?.checked, case: $('s-case')?.checked, tests: $('s-tests')?.checked });
function drawSearch(p) {
  ++app.visit;
  page(`<h1 id="asked"></h1><div id="found"></div><form id="options"><h2 id="status" role="status"></h2>
    <label class="option"><input type="checkbox" id="s-re"> Regex</label><label class="option"><input type="checkbox" id="s-case"> Diferenciar maiúsculas</label><label class="option"><input type="checkbox" id="s-tests"> Incluir testes</label>
    <input id="s-path" placeholder="Só em caminhos com…" aria-label="Só em caminhos com" autocomplete="off" spellcheck="false"></form><p id="spread"></p><div id="lines"></div>`, 'Procurar');
  $('s-path').value = p.path || '';
  for (const k of ['re', 'case', 'tests']) $('s-' + k).checked = p[k] === 'true';
  $('options').addEventListener('input', runSearch);
  $('options').addEventListener('submit', e => e.preventDefault());
}
async function openSearch(p, top) {
  $('q').value = p.q || '';
  drawSearch(p);
  $('q').focus();
  await runSearch();
  if (top) scrollTo(0, top);
}
function choices(items) {
  return `<ul class="results">${items.map(x => `<li><a href="${x.href}"><b>${escapeHTML(x.name)}</b> <span>${escapeHTML(x.note)}</span></a></li>`).join('')}</ul>`;
}
const fileChoice = line => ({ path }) => ({ href: urlOf(path, line), name: baseName(path), note: dirName(path).slice(0, -1) });
async function runSearch() {
  searchAbort?.abort();
  const { signal } = searchAbort = new AbortController();
  const p = searchParams(), q = p.q.trim();
  $('asked').textContent = q || 'O que você procura?';
  history.replaceState(history.state, '', '/search?' + query(p));
  const link = /(?:\/blob\/[^/]+\/|\+\/[^:]+:(?:v8\/)?)([\w./+-]+)/.exec(q);
  const jump = /^:(\d+)$/.exec(q);
  const only = html => { $('found').innerHTML = html; $('options').hidden = true; $('spread').innerHTML = $('lines').innerHTML = ''; choose(0); };
  if (link) return only(choices([fileChoice(+(/(?:#L?|;l=)(\d+)/.exec(q)?.[1] || 0))({ path: link[1] })]));
  if (jump && app.last) return only(choices([{ href: urlOf(app.last, +jump[1]), name: `Linha ${jump[1]}`, note: baseName(app.last) }]));
  await booted;
  if (signal.aborted) return;
  if (!q) {
    const list = recent().filter(x => app.set.has(x)).slice(0, 12);
    return only(list.length ? `<h2>Abertos há pouco</h2>${choices(list.map(fileChoice(0)))}` : '<p class="lead">Digite um arquivo, um símbolo ou qualquer trecho de código. Um link do GitHub também funciona.</p>');
  }
  const [name, line] = q.split(/:(?=\d+$)/);
  const files = p.re ? [] : matchFiles(name, 8);
  const [symbols, text] = await Promise.all([
    p.re || /[/.]|-/.test(name) ? [] : getJSON('symbols', { q: name }, signal).catch(() => []),
    q.length < 2 ? null : getJSON('search', p, signal).catch(e => ({ failed: e.message })),
  ]);
  if (signal.aborted || !$('found')) return;
  const some = symbols.slice(0, 8).map(x => ({ href: urlOf(x.path, x.line), name: x.name, note: `${x.kind} em ${baseName(x.path)}` }));
  $('found').innerHTML = (some.length ? `<div><h2>Símbolos</h2>${choices(some)}</div>` : '') + (files.length ? `<div><h2>Arquivos</h2>${choices(files.map(fileChoice(+line || 0)))}</div>` : '');
  $('options').hidden = !text;
  if (text?.failed) $('status').textContent = p.re ? 'Regex inválida: ' + text.failed.split('\n').pop().replace('error: ', '') : 'A busca falhou. O servidor ainda está rodando?';
  else if (text) $('status').textContent = text.total ? `${count(text.total, 'linha', 'linhas')} de código` + (text.shown < text.total ? `, as primeiras ${text.shown.toLocaleString('pt-BR')} abaixo` : '') : 'Nenhuma linha de código';
  const hits = files => files.reduce((n, f) => n + f.hits.length, 0);
  app.layers = new Map([...Map.groupBy(text?.files || [], f => f.layer)].sort((a, b) => hits(b[1]) - hits(a[1])));
  drawSpread('');
  choose(0);
}
function drawSpread(only) {
  const layers = [...app.layers].map(([layer, files]) => [layer, files.reduce((n, f) => n + f.hits.length, 0)]);
  $('spread').innerHTML = layers.length > 1 ? layers.map(([layer, n]) => `<button data-layer="${escapeHTML(layer)}" aria-pressed="${layer === only}">${escapeHTML(layer)} <small>${n}</small></button>`).join('') : '';
  $('lines').innerHTML = drawFiles(only ? app.layers.get(only) : [...app.layers.values()].flat(), 150, true);
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-layer]');
  if (!b) return;
  drawSpread(b.getAttribute('aria-pressed') === 'true' ? '' : b.dataset.layer);
  choose(0);
});
function choose(i) {
  const all = document.querySelectorAll('.results a, #lines .hit');
  document.querySelector('.chosen')?.classList.remove('chosen');
  app.chosen = Math.max(0, Math.min(i, all.length - 1));
  const a = all[app.chosen];
  a?.classList.add('chosen');
  if (i) a?.scrollIntoView({ block: 'nearest' });
}
$('q').addEventListener('input', () => {
  if (location.pathname !== '/search') {
    remember();
    history.pushState(null, '', '/search');
    app.searching = true;
    drawSearch({});
  }
  runSearch();
});
$('q').addEventListener('keydown', async e => {
  if (e.key === 'Escape') {
    $('q').blur();
    if (app.searching) history.back();
  } else if (location.pathname !== '/search') {
    if (e.key === 'Enter' && !$('q').value) visit('/search');
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    choose(app.chosen + (e.key === 'ArrowDown' ? 1 : -1));
  } else if (e.key === 'Enter') {
    document.querySelector('.chosen')?.click();
  }
});
$('top').addEventListener('submit', e => e.preventDefault());

const nameTheme = () => { $('theme').ariaLabel = $('theme').title = document.documentElement.dataset.theme === 'dark' ? 'Tema claro' : 'Tema escuro'; };
$('theme').onclick = () => {
  localStorage.look = document.documentElement.dataset.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  nameTheme();
};
nameTheme();
function toggleSide() {
  const shown = document.documentElement.classList.toggle('side');
  if (innerWidth > 900) localStorage.side = shown ? '1' : '0';
  if (shown && tree.active >= 0) tree.activate(tree.active, true);
}
$('toggle').onclick = toggleSide;
$('shade').onclick = toggleSide;

addEventListener('keydown', e => {
  const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase(), typing = /INPUT/.test(e.target.tagName);
  const act = fn => { e.preventDefault(); fn(); };
  if (mod && (key === 'p' || key === 'k') || key === '/' && !mod && !typing) return act(() => { hideCard(); document.documentElement.classList.add('side'); $('q').select(); $('q').focus(); });
  if (mod && key === 'b') return act(toggleSide);
  if (mod && key === 'f' && view.file) return act(openFind);
  if (mod && key === 'a' && view.file && !typing) return act(() => { view.all = true; getSelection().selectAllChildren(canvas); });
  if (e.key === 'Escape') {
    hideCard();
    if (!$('find').hidden) return closeFind();
    if (view.file && !typing) {
      view.word = '';
      view.range = null;
      repaintMarks();
    }
  }
  if (key === 'o' && !mod && !e.altKey && !typing && view.file?.companions.length && location.pathname === urlOf(view.file.path)) {
    const all = view.file.companions.map(c => c[1]);
    act(() => go(all[(all.indexOf(view.file.path) + 1) % all.length]));
  }
});

async function boot() {
  const b = await getJSON('boot', {});
  Object.assign(app, { head: b.head, files: b.files, bytecodes: b.bytecodes, set: new Set(b.files), lower: b.files.map(f => f.toLowerCase()) });
  buildDirs();
  $('head').textContent = 'v8 @ ' + b.head.slice(0, 12);
  if (view.file) { drawHeader(view.file); revealInTree(view.file.path); } else app.at ? revealInTree(app.at) : drawTree();
}
addEventListener('focus', async () => {
  const head = await fetch('/api/head').then(r => r.text()).catch(() => app.head);
  if (!app.head || head === app.head) return;
  cache.clear();
  await boot();
  view.file = null;
  route({ top: scrollY });
});

const SHADES = { dark: ['#16306f', '#1f4bb8', '#2f6bff', '#6fa6ff', '#b8d6ff', '#f2f8ff'], light: ['#d3e0fb', '#a9c3fa', '#7ba4f8', '#4a80f6', '#1c59f5', '#0b2f94'] };
const solid = (() => {
  const TUBE = .2, SIDES = 40, out = [];
  const stroke = (curve, steps) => {
    for (let i = 0; i < steps; i++) {
      const t = i / steps, c = curve(t), d = curve(t + .0005);
      let x = d[0] - c[0], y = d[1] - c[1], z = d[2] - c[2], l = Math.hypot(x, y, z);
      x /= l; y /= l; z /= l;
      l = Math.hypot(x, y) || 1;
      const nx = y / l, ny = -x / l, bx = -z * ny, by = z * nx, bz = x * ny - y * nx;
      for (let j = 0; j < SIDES; j++) {
        const a = j / SIDES * Math.PI * 2, u = Math.cos(a), v = Math.sin(a), n = [nx * u + bx * v, ny * u + by * v, bz * v];
        out.push(c[0] + n[0] * TUBE, c[1] + n[1] * TUBE, c[2] + n[2] * TUBE, ...n);
      }
    }
  };
  stroke(t => [-1.62 + .64 * t, .92 - 1.84 * t, 0], 120);
  stroke(t => [-.34 - .64 * t, .92 - 1.84 * t, 0], 120);
  stroke(t => { const a = t * Math.PI * 2; return [.94 + .62 * Math.sin(2 * a) * (1 - .12 * Math.cos(a)), .92 * Math.cos(a), .14 * Math.sin(a)]; }, 360);
  return new Float32Array(out);
})();
customElements.define('v8-art', class extends HTMLElement {
  connectedCallback() {
    const canvas = this.firstElementChild, g = canvas.getContext('2d'), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let cols = 0, rows = 0, cw = 0, ch = 0, W = 0, H = 0, raf = 0, last = 0, seen = false, depth, light, tx = 0, ty = 0, gx = 0, gy = 0;
    const text = () => app.bytecodes.length ? app.bytecodes.map(b => b[0]).join(' ') + ' ' : 'Ldar Star Add Return ';
    const draw = ms => {
      raf = seen && !still ? requestAnimationFrame(draw) : 0;
      if (ms - last < 32 && !still) return;
      last = ms;
      const s = still ? 0 : ms / 1000;
      gx += (tx - gx) * .06;
      gy += (ty - gy) * .06;
      const a = Math.sin(s * .5) * .55 + gx * .3, b = .14 + Math.sin(s * .37) * .14 + gy * .2;
      const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), k = Math.min(W / 4.2, H / 2.7) * 4;
      depth.fill(-9);
      light.fill(-1);
      for (let i = 0; i < solid.length; i += 6) {
        const X = solid[i], Y = solid[i + 1], Z = solid[i + 2];
        const x = X * ca + Z * sa, w = -X * sa + Z * ca, y = Y * cb - w * sb, z = Y * sb + w * cb, p = k / (4 - z);
        const c = (W / 2 + x * p) / cw | 0, r = (H / 2 - y * p) / ch | 0;
        if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
        const q = r * cols + c;
        if (z <= depth[q]) continue;
        depth[q] = z;
        const nx = solid[i + 3] * ca + solid[i + 5] * sa, nw = -solid[i + 3] * sa + solid[i + 5] * ca;
        const ny = solid[i + 4] * cb - nw * sb, nz = solid[i + 4] * sb + nw * cb;
        light[q] = Math.min(5, Math.max(0, .08 + .92 * (-.45 * nx + .6 * ny + .66 * nz)) * 6 | 0);
      }
      g.clearRect(0, 0, W, H);
      const shades = SHADES[document.documentElement.dataset.theme], words = this.words ||= text(), shift = still ? 0 : s * 2 | 0;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols;) {
          const shade = light[r * cols + c], from = c;
          let run = '';
          while (c < cols && light[r * cols + c] === shade) run += words[(r * cols + c + r * 7 + shift) % words.length], c++;
          if (shade < 0) continue;
          g.fillStyle = shades[shade];
          g.fillText(run, from * cw, r * ch);
        }
      }
    };
    const kick = () => { if (!raf && depth) raf = requestAnimationFrame(draw); };
    const size = () => {
      W = this.clientWidth;
      H = this.clientHeight;
      if (!W) return;
      const q = Math.min(devicePixelRatio, 2), px = W < 420 ? 8 : 11;
      canvas.width = W * q;
      canvas.height = H * q;
      g.setTransform(q, 0, 0, q, 0, 0);
      g.font = `500 ${px}px "Geist Mono"`;
      g.textBaseline = 'top';
      cw = g.measureText('0'.repeat(50)).width / 50;
      ch = px * 1.2;
      cols = Math.ceil(W / cw);
      rows = Math.ceil(H / ch);
      depth = new Float32Array(cols * rows);
      light = new Int8Array(cols * rows);
      last = 0;
      kick();
    };
    const look = e => { tx = e.clientX / innerWidth * 2 - 1; ty = e.clientY / innerHeight * 2 - 1; };
    const resized = new ResizeObserver(size), shown = new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) kick(); });
    resized.observe(this);
    shown.observe(this);
    if (!still) addEventListener('pointermove', look, { passive: true });
    this.stop = () => { resized.disconnect(); shown.disconnect(); cancelAnimationFrame(raf); seen = false; removeEventListener('pointermove', look); };
  }
  disconnectedCallback() { this.stop(); }
});

measure();
const booted = boot();
route(history.state);
document.fonts.load('14px "Geist Mono"').then(() => {
  const old = view.char;
  measure();
  if (view.file && Math.abs(old - view.char) > .001) { const { range } = view; show(view.file, scrollY); view.range = range; repaintMarks(); }
});
