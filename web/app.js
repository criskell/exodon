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
const ESSENTIALS = {
  'src/parsing': [
    ['parser.cc', 'Monta a AST a partir dos tokens'],
    ['parser-base.h', 'A gramática, comum ao parser e ao preparser'],
    ['scanner.cc', 'Transforma o texto em tokens'],
    ['preparser.cc', 'Passa rápido pelas funções que ainda não rodaram'],
    ['parsing.cc', 'Ponto de entrada da análise'],
  ],
  'src/ast': [
    ['ast.h', 'Todos os nós da árvore sintática'],
    ['scopes.cc', 'Resolve variáveis e decide onde cada uma vive'],
    ['ast-value-factory.h', 'Strings e constantes usadas pela AST'],
    ['variables.h', 'O que o V8 sabe sobre cada variável'],
  ],
  'src/interpreter': [
    ['bytecode-generator.cc', 'Percorre a AST e gera o bytecode'],
    ['bytecodes.h', 'A lista de todos os bytecodes'],
    ['interpreter-generator.cc', 'O que cada bytecode faz ao rodar'],
    ['bytecode-array-builder.cc', 'Escreve as instruções uma a uma'],
    ['interpreter-assembler.cc', 'As peças usadas pelos handlers'],
    ['interpreter.cc', 'Liga a geração de bytecode ao resto do V8'],
  ],
  'src/baseline': [
    ['baseline-compiler.cc', 'Traduz cada bytecode para código nativo'],
    ['baseline-batch-compiler.cc', 'Junta funções para compilar em lote'],
    ['baseline.cc', 'Ponto de entrada do Sparkplug'],
  ],
  'src/maglev': [
    ['maglev-graph-builder.cc', 'Lê o bytecode e o feedback e monta o grafo'],
    ['maglev-ir.h', 'Todos os nós do grafo'],
    ['maglev-ir.cc', 'O código de máquina que cada nó gera'],
    ['maglev-compiler.cc', 'Coordena as fases da compilação'],
    ['maglev-graph-optimizer.cc', 'Simplifica o grafo já montado'],
    ['maglev-regalloc.cc', 'Escolhe os registradores'],
    ['maglev-code-generator.cc', 'Emite o código final'],
  ],
  'src/compiler': [
    ['pipeline.cc', 'A sequência de fases do TurboFan'],
    ['js-native-context-specialization.cc', 'Usa o feedback para especializar acessos a propriedades'],
    ['js-call-reducer.cc', 'Substitui chamadas a builtins conhecidos'],
    ['js-inlining.cc', 'Coloca o corpo de uma função dentro de outra'],
    ['bytecode-graph-builder.cc', 'Monta o grafo a partir do bytecode'],
    ['js-heap-broker.cc', 'Leitura segura do heap durante a compilação'],
    ['simplified-lowering.cc', 'Escolhe a representação de cada valor'],
  ],
  'src/compiler/turboshaft': [
    ['operations.h', 'Todas as operações do grafo'],
    ['assembler.h', 'Como as fases escrevem novas operações'],
    ['turbolev-graph-builder.cc', 'Converte o grafo do Maglev para o Turboshaft'],
    ['graph.h', 'A estrutura do grafo'],
    ['copying-phase.h', 'A base das fases que reescrevem o grafo'],
    ['machine-optimization-reducer.h', 'Simplificações no nível da máquina'],
  ],
  'src/codegen': [
    ['code-stub-assembler.cc', 'A biblioteca usada para escrever builtins'],
    ['compiler.cc', 'Decide quando e como compilar uma função'],
    ['macro-assembler.h', 'Instruções de máquina em alto nível'],
    ['interface-descriptors.h', 'Como os argumentos chegam a cada builtin'],
    ['assembler.h', 'A base dos emissores de instruções'],
  ],
  'src/deoptimizer': [
    ['deoptimizer.cc', 'Volta do código otimizado para o bytecode'],
    ['translated-state.cc', 'Reconstrói os valores que o otimizador eliminou'],
    ['deoptimize-reason.h', 'Todos os motivos para desotimizar'],
    ['frame-translation-builder.cc', 'Grava como refazer cada frame'],
  ],
  'src/execution': [
    ['isolate.cc', 'O estado de uma instância do V8'],
    ['tiering-manager.cc', 'Decide quando uma função sobe de compilador'],
    ['frames.cc', 'Percorre a pilha de chamadas'],
    ['execution.cc', 'Entra em código JavaScript a partir do C++'],
    ['messages.cc', 'Mensagens e pilhas de erro'],
    ['stack-guard.cc', 'Interrupções e limite da pilha'],
  ],
  'src/objects': [
    ['map.h', 'A forma de cada objeto (hidden class)'],
    ['js-objects.cc', 'Propriedades e protótipos dos objetos JavaScript'],
    ['objects.cc', 'Operações comuns a todos os objetos'],
    ['elements.cc', 'Como os elementos de arrays são guardados'],
    ['lookup.cc', 'Procura uma propriedade pela cadeia de protótipos'],
    ['feedback-vector.h', 'O que o código aprende enquanto roda'],
    ['shared-function-info.h', 'O que é comum a todas as closures de uma função'],
    ['js-function.h', 'As funções JavaScript'],
  ],
  'src/ic': [
    ['ic.cc', 'Aprende com cada acesso e instala o atalho'],
    ['accessor-assembler.cc', 'O caminho rápido de leitura e escrita'],
    ['handler-configuration.h', 'Como um atalho descreve onde está o valor'],
    ['stub-cache.cc', 'Cache global para acessos muito variados'],
  ],
  'src/builtins': [
    ['builtins-definitions.h', 'A lista de todos os builtins'],
    ['base.tq', 'Tipos e funções básicas do Torque'],
    ['builtins-array-gen.cc', 'Métodos de Array em CSA'],
    ['builtins-call-gen.cc', 'Como as chamadas são feitas'],
    ['promise-abstract-operations.tq', 'A base das promises'],
    ['setup-builtins-internal.cc', 'Gera todos os builtins'],
  ],
  'src/runtime': [
    ['runtime.h', 'A lista de funções do runtime'],
    ['runtime-compiler.cc', 'Pedidos de compilação e desotimização'],
    ['runtime-object.cc', 'Caminho lento das propriedades'],
    ['runtime-test.cc', 'As funções % usadas nos testes'],
  ],
  'src/heap': [
    ['heap.cc', 'Coordena a memória e as coletas'],
    ['scavenger.cc', 'Coleta rápida dos objetos novos'],
    ['mark-compact.cc', 'Coleta completa, com compactação'],
    ['incremental-marking.cc', 'Divide a marcação em passos curtos'],
    ['concurrent-marking.cc', 'Marca objetos em outras threads'],
    ['factory.cc', 'Cria os objetos do heap'],
    ['heap-write-barrier.cc', 'Avisa o coletor quando um ponteiro muda'],
  ],
  'src/handles': [
    ['handles.h', 'Ponteiros seguros enquanto o coletor move objetos'],
    ['global-handles.cc', 'Referências que sobrevivem ao escopo'],
  ],
  'src/snapshot': [
    ['snapshot.cc', 'Carrega o heap inicial já pronto'],
    ['serializer.cc', 'Transforma objetos em bytes'],
    ['deserializer.cc', 'Refaz os objetos a partir dos bytes'],
    ['code-serializer.cc', 'O cache de código'],
  ],
  'src/regexp': [
    ['regexp.cc', 'Escolhe como executar cada expressão'],
    ['regexp-parser.cc', 'Lê o padrão'],
    ['regexp-compiler.cc', 'Transforma o padrão em código'],
    ['regexp-interpreter.cc', 'Executa sem gerar código nativo'],
  ],
  'src/json': [
    ['json-parser.cc', 'JSON.parse'],
    ['json-stringifier.cc', 'JSON.stringify'],
  ],
  'src/wasm': [
    ['function-body-decoder-impl.h', 'Valida e decodifica as funções'],
    ['module-decoder.cc', 'Lê o arquivo .wasm'],
    ['wasm-engine.cc', 'O estado global do WebAssembly'],
    ['module-compiler.cc', 'Organiza a compilação dos módulos'],
    ['turboshaft-graph-interface.cc', 'Leva o WebAssembly ao Turboshaft'],
    ['module-instantiate.cc', 'Cria a instância com seus imports'],
  ],
  'src/torque': [
    ['torque-parser.cc', 'A gramática do Torque'],
    ['implementation-visitor.cc', 'Gera o C++ a partir do Torque'],
    ['torque-compiler.cc', 'Ponto de entrada do compilador'],
  ],
  'src/api': [
    ['api.cc', 'A implementação da API pública'],
    ['api-natives.cc', 'Cria objetos a partir de templates'],
  ],
  'src/d8': [
    ['d8.cc', 'O shell de linha de comando'],
  ],
  'src/debug': [
    ['debug.cc', 'Breakpoints e execução passo a passo'],
    ['debug-interface.cc', 'A API usada pelo DevTools'],
  ],
  'src/flags': [
    ['flag-definitions.h', 'A lista de todas as flags'],
  ],
  'src/sandbox': [
    ['sandbox.cc', 'Reserva a região isolada de memória'],
    ['external-pointer-table.h', 'Ponteiros para fora da sandbox'],
    ['js-dispatch-table.h', 'O código atual de cada função JavaScript'],
  ],
  'src/profiler': [
    ['cpu-profiler.cc', 'O perfil de CPU'],
    ['heap-snapshot-generator.cc', 'A foto do heap que o DevTools mostra'],
  ],
  'src/init': [
    ['bootstrapper.cc', 'Cria os objetos globais do JavaScript'],
    ['v8.cc', 'Liga e desliga o V8'],
  ],
  'src/numbers': [
    ['conversions.cc', 'Converte entre números e texto'],
    ['math-random.cc', 'Math.random'],
  ],
  'src/strings': [
    ['string-builder.cc', 'Monta strings longas'],
    ['unicode.cc', 'Codificação de texto'],
  ],
  'src/inspector': [
    ['v8-debugger-agent-impl.cc', 'O depurador do DevTools'],
    ['v8-runtime-agent-impl.cc', 'Avalia expressões pelo DevTools'],
    ['v8-inspector-impl.cc', 'Ponto de entrada do inspector'],
  ],
  'include': [
    ['v8-isolate.h', 'A instância do V8 vista por quem a usa'],
    ['v8-local-handle.h', 'As referências Local'],
    ['v8-object.h', 'Objetos JavaScript em C++'],
    ['v8-template.h', 'Expõe funções C++ ao JavaScript'],
    ['v8-script.h', 'Compila e roda scripts'],
  ],
};
const KNOWN_AS = { 'src/interpreter': 'Ignition', 'src/baseline': 'Sparkplug', 'src/compiler': 'TurboFan', 'src/ic': 'inline caches', 'src/heap': 'coleta de lixo' };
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
const ICONS = {
  shaft: '<path d="M2.8 2.6 11 5v6l-8.2 2.4zM5.6 3.500v9M8.3 4.3v7.4M11 8h3.7M14.7 6.3v3.4"/>',
  anchor: '<circle cx="8" cy="3.4" r="1.8"/><path d="M8 5.2v9M5.4 7.8h5.2M2 9.6c.3 2.8 2.7 4.6 6 4.6s5.7-1.8 6-4.6"/>',
  scan: '<path d="M1.8 5V3.3A1.5 1.5 0 0 1 3.3 1.8H5M11 1.8h1.7a1.5 1.5 0 0 1 1.5 1.5V5M14.2 11v1.7a1.5 1.5 0 0 1-1.5 1.5H11M5 14.2H3.3a1.5 1.5 0 0 1-1.5-1.5V11"/><path d="M4.8 6.4h6.4M4.8 9.6h3.6"/>',
  folder: '<path d="M1.8 4.2a1.5 1.5 0 0 1 1.5-1.5h2.5a1.5 1.5 0 0 1 1.1.5l.9 1h4.9a1.5 1.5 0 0 1 1.5 1.5v6.1a1.5 1.5 0 0 1-1.5 1.5H3.3a1.5 1.5 0 0 1-1.5-1.5z"/>',
  unfolded: '<path d="M1.8 11.8V4.2a1.5 1.5 0 0 1 1.5-1.5h2.5a1.5 1.5 0 0 1 1.1.5l.9 1h3.9a1.5 1.5 0 0 1 1.5 1.5V7"/><path d="M4.6 7h9.2a1 1 0 0 1 1 1.3l-1.1 3.9a1.5 1.5 0 0 1-1.4 1.1H2.8a1 1 0 0 1-1-1.3l1.4-4A1.5 1.5 0 0 1 4.6 7z"/>',
  tree: '<path d="M8 5.2V8M3.8 10.6V8h8.4v2.6"/><circle cx="8" cy="3.4" r="1.9"/><circle cx="3.8" cy="12.5" r="1.9"/><circle cx="12.2" cy="12.5" r="1.9"/>',
  flame: '<path d="M8.3 1.5c.4 2.6 4.5 4.1 4.5 7.9a4.8 4.8 0 0 1-9.6 0c0-1.8.9-3.2 2-4.1.2 1 .7 1.7 1.4 2 0-2.3.4-4.3 1.7-5.8zM8 14.2a2.2 2.2 0 0 1-2.2-2.2c0-1.2 1.3-1.9 2-3 1.2.9 2.4 1.8 2.4 3A2.2 2.2 0 0 1 8 14.2z"/>',
  plug: '<path d="M8 1.3v2.5M6.1 3.8h3.8l.7 3.8H5.4zM4 7.6h8v2.7H4zM8 10.3v2.2M10.8 10.3v4.2H7.6"/>',
  train: '<path d="M4.9 1.7h6.2a1.6 1.6 0 0 1 1.6 1.3l1.2 5.7a2 2 0 0 1-2 2.4H4.1a2 2 0 0 1-2-2.4L3.3 3a1.6 1.6 0 0 1 1.6-1.3z"/><path d="M2.9 6.5h10.2M2.5 14.3h11"/><path class="dot" d="M5 8.8h.01M11 8.8h.01"/>',
  fan: '<circle cx="8" cy="8" r="6.5"/><g class="spin"><path transform="rotate(0 8 8)" d="M8 6.6C6.9 5.3 7.2 3.5 8.9 2.6"/><path transform="rotate(60 8 8)" d="M8 6.6C6.9 5.3 7.2 3.5 8.9 2.6"/><path transform="rotate(120 8 8)" d="M8 6.6C6.9 5.3 7.2 3.5 8.9 2.6"/><path transform="rotate(180 8 8)" d="M8 6.6C6.9 5.3 7.2 3.5 8.9 2.6"/><path transform="rotate(240 8 8)" d="M8 6.6C6.9 5.3 7.2 3.5 8.9 2.6"/><path transform="rotate(3 8 8)" d="M8 6.6C6.9 5.3 7.2 3.5 8.9 2.6"/></g><circle class="solid" cx="8" cy="8" r="1.3"/>',
  cube: '<path d="M8 1.5 13.8 4.7v6.6L8 14.5l-5.8-3.2V4.7z"/><path d="M2.4 4.8 8 8l5.6-3.2M8 8v6.3"/>',
  slots: '<rect class="solid" x="2" y="2" width="5" height="5" rx="1.3"/><rect x="9" y="2" width="5" height="5" rx="1.3"/><rect x="2" y="9" width="5" height="5" rx="1.3"/><rect x="9" y="9" width="5" height="5" rx="1.3"/>',
  nut: '<path d="M4.9 2.5h6.2L14.3 8l-3.2 5.5H4.9L1.7 8z"/><circle cx="8" cy="8" r="2.3"/>',
  heap: '<rect x="1.8" y="8.8" width="5.7" height="5.2" rx="1.2"/><rect x="8.5" y="8.8" width="5.7" height="5.2" rx="1.2"/><rect x="5.2" y="2.4" width="5.7" height="5.2" rx="1.2"/>',
  back: '<path d="M5.8 2.8 2.5 6.1l3.3 3.3M2.8 6.1h6.9a3.7 3.7 0 0 1 0 7.4H5.5"/>',
  flask: '<path d="M6.3 1.8v4.4l-3.7 6a1.4 1.4 0 0 0 1.2 2.1h8.4a1.4 1.4 0 0 0 1.2-2.1l-3.7-6V1.8"/><path d="M5 1.8h6M4.3 10h7.4"/>',
  star: '<path d="M10 2.5v6.5M7.2 4.1l5.6 3.3M12.8 4.1 7.2 7.4"/><circle cx="3.8" cy="12.3" r="1.3"/>',
  tq: '<path d="M8 1.3 13.8 4.6v6.8L8 14.7 2.2 11.4V4.6z"/><path d="M5.8 6h4.4M8 6v4.6"/>',
  md: '<path d="M1.8 11.5v-7L4.5 8l2.7-3.5v7M11.8 4.5v6.3M9.5 8.7l2.3 2.5 2.3-2.5"/>',
  json: '<path d="M6 2.5c-2 0-2 1.2-2 2.7S3.5 8 2 8c1.5 0 2 1.2 2 2.8s0 2.7 2 2.7M10 2.5c2 0 2 1.2 2 2.7S12.5 8 14 8c-1.5 0-2 1.2-2 2.8s0 2.7-2 2.7"/>',
  sh: '<path d="M2.5 4 6.5 8l-4 4M8.5 12.5h5"/>',
  wasm: '<path d="M2 2h3.9a2.1 2.1 0 0 0 4.2 0H14v12H2z"/><path d="M4.2 8l.9 3.6L6.2 8.5l1.1 3.1.9-3.6M9.8 11.6 11 8l1.2 3.6"/>',
  play: '<circle cx="8" cy="8" r="6.3"/><path class="solid" d="M6.7 5.3v5.4L11 8z"/>',
  gear: '<circle cx="8" cy="8" r="4.3"/><circle cx="8" cy="8" r="1.5"/><path d="M8 1.5v2.2M8 12.3v2.2M1.5 8h2.2M12.3 8h2.2M3.4 3.4 5 5M11 11l1.6 1.6M12.6 3.4 11 5M5 11l-1.6 1.6"/>',
  code: '<path d="M4.6 4.2 1.7 8l2.9 3.8M11.4 4.2 14.3 8l-2.9 3.8"/><path d="M9.2 3 6.8 13"/>',
  split: '<path d="M5 8h1.5l4-4M6.5 8l4 4"/><circle cx="3.2" cy="8" r="1.7"/><circle cx="12" cy="3.5" r="1.7"/><circle cx="12" cy="12.5" r="1.7"/>',
  chain: '<path d="M7 4.7l1.5-1.5a3 3 0 0 1 4.3 4.3L11.3 9"/><path d="M9 11.3l-1.5 1.5a3 3 0 0 1-4.3-4.3L4.7 7"/><path d="M6.3 9.7l3.4-3.4"/>',
  quote: '<path d="M6.3 3.7C3.8 4.7 2.3 6.5 2.3 9.3v2.9h4V8.6H2.4M13.7 3.7c-2.5 1-4 2.8-4 5.6v2.9h4V8.6H9.8"/>',
  hash: '<path d="M6.3 2 4.7 14M11.3 2 9.7 14"/><path d="M2.5 5.7h11.5M2 10.3h11.5"/>',
  date: '<rect x="1.9" y="3" width="12.2" height="11.2" rx="1.8"/><path d="M1.9 6.7h12.2M5 1.5v3M11 1.5v3"/>',
  photo: '<path d="M5.4 2.7h5.2l1 1.7h1.2a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5H3.2a1.5 1.5 0 0 1-1.5-1.5v-6a1.5 1.5 0 0 1 1.5-1.5h1.2z"/><circle cx="8" cy="8.7" r="2.5"/>',
  shield: '<path d="M8 1.5 13.5 3.6v3.9c0 3.4-2.2 5.8-5.5 7-3.3-1.2-5.5-3.6-5.5-7V3.6z"/><path d="M5.6 7.9l1.7 1.7 3.1-3.3"/>',
  bug: '<path d="M5 6.3h6v4a3 3 0 0 1-6 0zM5.7 6.3V5.2a2.3 2.3 0 0 1 4.6 0v1.1M5 7.7 2.3 6.2M11 7.7l2.7-1.5M5 10H2M11 10h3M5.6 12.2l-2.3 1.7M10.4 12.2l2.3 1.7"/>',
  lens: '<circle cx="7" cy="7" r="4.7"/><path d="M10.5 10.5l3.7 3.7"/>',
  pulse: '<path d="M1.2 8.5h2.6L6 3l3.5 10 2-4.5h3.3"/>',
  chart: '<path d="M3 13.5V8.5M8 13.5v-11M13 13.5v-7"/>',
  flag: '<path d="M3.3 14.5v-12h9.4l-2 3.2 2 3.2H3.3"/>',
  zone: '<path d="M2.3 5V2.3H5M11 2.3h2.7V5M13.7 11v2.7H11M5 13.7H2.3V11M5.8 5.8h4.4v4.4H5.8z"/>',
  door: '<path d="M8 2h4.5a1.3 1.3 0 0 1 1.3 1.3v9.4a1.3 1.3 0 0 1-1.3 1.3H8M2 8h7.5M6.5 5l3 3-3 3"/>',
  bytes: '<path d="M2 3.5h3.5M9 3.5h5M2 8h7M12.5 8H14M2 12.5h2M7.5 12.5H14"/>',
  up: '<path d="M13 13H8.5a3 3 0 0 1-3-3V3.3M2.3 6.5l3.2-3.2 3.2 3.2"/>',
  pair: '<path d="M10.3 1.5H7a1.3 1.3 0 0 0-1.3 1.3v7a1.3 1.3 0 0 0 1.3 1.3h5.4a1.3 1.3 0 0 0 1.3-1.3V4.9zM10.3 1.5v3.4h3.4M5.7 4.8H3.9a1.3 1.3 0 0 0-1.3 1.3v7.1a1.3 1.3 0 0 0 1.3 1.3h5.4a1.3 1.3 0 0 0 1.3-1.3v-2.1"/>',
  cols: '<path d="M2 3.5h4.5M9.5 3.5H14M2 8h4.5M9.5 8H14M2 12.5h4.5M9.5 12.5H14"/>',
  files: '<path d="M2 3h5M9.5 8H14M9.5 13H14"/><path d="M4 5.5V13h3M4 8h3"/>',
  page: '<path d="M9.2 1.8H4.6a1.3 1.3 0 0 0-1.3 1.3v9.8a1.3 1.3 0 0 0 1.3 1.3h6.8a1.3 1.3 0 0 0 1.3-1.3V5.3zM9.2 1.8v3.5h3.5"/>',
  rows: '<path d="M2.5 4h11M2.5 8h11M2.5 12h11"/>',
  text: '<path d="M2.5 4h11M2.5 8h7M2.5 12h9"/>',
};
const FOLDER_ICONS = { 'src/parsing': 'scan', 'src/ast': 'tree', 'src/interpreter': 'flame', 'src/baseline': 'plug', 'src/maglev': 'train', 'src/compiler': 'fan', 'src/compiler/turboshaft': 'shaft', 'src/objects': 'cube', 'src/ic': 'slots', 'src/builtins': 'nut', 'src/heap': 'heap', 'src/deoptimizer': 'back', 'src/torque': 'tq', 'src/wasm': 'wasm', 'src/regexp': 'star', test: 'flask', testing: 'flask', 'src/execution': 'play', 'src/runtime': 'gear', 'src/codegen': 'code', 'src/compiler-dispatcher': 'split', 'src/tasks': 'split', 'src/handles': 'chain', 'src/strings': 'quote', 'src/numbers': 'hash', 'src/bigint': 'hash', 'src/date': 'date', 'src/json': 'json', 'src/snapshot': 'photo', 'src/sandbox': 'shield', 'src/trap-handler': 'shield', 'src/debug': 'bug', 'src/inspector': 'lens', 'src/tracing': 'pulse', 'src/diagnostics': 'pulse', 'src/profiler': 'chart', 'src/libsampler': 'chart', 'src/logging': 'text', 'src/flags': 'flag', 'src/zone': 'zone', 'src/api': 'door', include: 'door', 'src/d8': 'sh', 'src/roots': 'anchor', 'src/init': 'play', tools: 'gear', docs: 'md' };
const SECTIONS = [
  ['Compilação', ['parsing', 'ast', 'interpreter', 'baseline', 'maglev', 'compiler', 'compiler/turboshaft', 'codegen', 'compiler-dispatcher', 'deoptimizer']],
  ['Execução e memória', ['execution', 'objects', 'ic', 'builtins', 'runtime', 'heap', 'handles', 'roots', 'snapshot']],
  ['Recursos da linguagem', ['regexp', 'strings', 'numbers', 'bigint', 'date', 'json', 'wasm', 'torque']],
];
const LIFTED = 'src/compiler/turboshaft';
const within = (path, dir) => inside(path, dir) && (dir !== dirName(LIFTED).slice(0, -1) || !inside(path, LIFTED));
const RAIL = [['scan', 'Parsing', 'src/parsing'], ['flame', 'Ignition', 'src/interpreter'], ['plug', 'Sparkplug', 'src/baseline'], ['train', 'Maglev', 'src/maglev'], ['fan', 'TurboFan', 'src/compiler'], ['shaft', 'Turboshaft', 'src/compiler/turboshaft'], ['back', 'Deoptimizer', 'src/deoptimizer'], ['cube', 'Objetos', 'src/objects'], ['slots', 'Inline caches', 'src/ic'], ['nut', 'Builtins', 'src/builtins'], ['heap', 'Heap', 'src/heap']];
const FILE_ICONS = { md: 'md', json: 'json', yaml: 'json', yml: 'json', sh: 'sh', gn: 'gear', gni: 'gear', bazel: 'gear', wasm: 'wasm' };
const icon = name => `<svg class="icon i-${name}" viewBox="0 0 16 16">${ICONS[name]}</svg>`;
const fileIcon = path => icon(FILE_ICONS[/\.(\w+)$/.exec(path)?.[1].toLowerCase()] || 'page');
const placeIcon = path => {
  for (let p = path; p; p = p.slice(0, Math.max(0, p.lastIndexOf('/')))) if (FOLDER_ICONS[p]) return icon(FOLDER_ICONS[p]);
  return icon('folder');
};
const FOREIGN = /^(arm|arm64|ia32|riscv|loong64|mips64|ppc|s390)$/;
const symbolURL = (name, at) => '/symbol/' + encodeURIComponent(name) + (at ? '?' + query(at) : '');
const count = (n, one, many) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
const crumbs = (path) => {
  const parts = path.split('/').filter(Boolean);
  return ['v8', ...parts.slice(0, -1)].map((p, i) => `<a href="/${i ? escapeHTML(parts.slice(0, i).join('/')) + '/' : ''}">${escapeHTML(p)}</a>`).join('<s>/</s>');
};

const calm = matchMedia('(prefers-reduced-motion: reduce)');
let moving;
function swap(change, motion = app.motion || 'go') {
  const root = document.documentElement;
  app.motion = '';
  if (!app.shown || calm.matches || document.hidden || !document.startViewTransition) {
    app.shown = true;
    return change();
  }
  root.dataset.motion = motion;
  const mine = moving = document.startViewTransition(change);
  mine.ready.catch(() => {});
  mine.finished.catch(() => {}).then(() => { if (moving === mine) delete root.dataset.motion; });
  return mine.updateCallbackDone;
}

function page(html, title, top, trail = title ? '<a href="/">v8</a>' : `${count(app.files.length, 'arquivo', 'arquivos')} na revisão ${app.head.slice(0, 12)}`) {
  $('file').hidden = $('find').hidden = true;
  view.file = null;
  app.listing = '';
  $('map').hidden = true;
  $('crumbs').innerHTML = trail;
  markTiers('');
  $('variants').innerHTML = $('tools').innerHTML = '';
  $('name').textContent = title ? baseName(title) : 'exodon';
  $('place').innerHTML = !title ? '' : /^\/search/.test(location.pathname) ? icon('lens') : location.pathname === '/bytecodes' ? icon('bytes') : /^\/symbol/.test(location.pathname) ? icon('cube') : placeIcon(title);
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
  $('percent').textContent = room > 0 && view.file ? `${Math.round(at * 100)}% de ${count(view.file.lines.length, 'linha', 'linhas')}` : '';
  drawMap();
}

let mapInk, mapAsked = 0;
new MutationObserver(() => { mapInk = null; drawMap(); }).observe(document.documentElement, { attributeFilter: ['data-theme'] });
new ResizeObserver(() => drawMap()).observe($('map'));
const mapLine = x => Math.min(view.file.lines.length, 1 + Math.floor(x / $('map').clientWidth * view.file.lines.length));
const functionAt = line => view.file.entries?.findLast(s => s.line <= line && s.end >= line && s.end > s.line);
function drawMap() {
  if (!mapAsked) mapAsked = requestAnimationFrame(paintMap);
}
function paintMap() {
  mapAsked = 0;
  const { file } = view, canvas = $('map');
  canvas.hidden = !file;
  if (!file || !canvas.clientWidth) return;
  const w = canvas.clientWidth, h = canvas.clientHeight, q = Math.min(devicePixelRatio, 2), n = file.lines.length;
  if (canvas.width !== Math.round(w * q)) {
    canvas.width = w * q;
    canvas.height = h * q;
  }
  const bars = Math.min(n, Math.floor(w / 3)), step = w / bars;
  if (file.shape?.length !== bars) {
    file.shape = new Float32Array(bars);
    for (let i = 0; i < bars; i++) {
      const from = Math.floor(i * n / bars), to = Math.max(from + 1, Math.floor((i + 1) * n / bars));
      let sum = 0;
      for (let l = from; l < to; l++) sum += Math.min(80, (file.lines[l + 1] ?? file.text.length) - file.lines[l] - 1);
      file.shape[i] = Math.max(0, sum) / (to - from) / 80;
    }
    const sorted = file.shape.slice().sort(), low = sorted[bars * .03 | 0], span = sorted[bars * .98 | 0] - low || 1;
    file.shape = file.shape.map(v => .08 + .92 * Math.min(1, Math.max(0, (v - low) / span)));
  }
  if (!mapInk) {
    const css = getComputedStyle(document.documentElement);
    mapInk = ['--edge', '--blue', '--accent', '--head', '--row', '--string'].map(v => css.getPropertyValue(v).trim());
  }
  const g = canvas.getContext('2d'), [rest, own, seen, name, band, hit] = mapInk;
  const first = Math.max(0, scrolled() / LINE), last = first + (innerHeight - HEAD) / LINE, now = functionAt(app.within);
  g.setTransform(q, 0, 0, q, 0, 0);
  g.clearRect(0, 0, w, h);
  const age = app.grow ? performance.now() - app.grow : 1e4;
  if (age > 700) app.grow = 0;
  g.fillStyle = band;
  g.fillRect(first / n * w, 0, Math.max(3, (Math.min(n, last) - first) / n * w), h);
  for (let i = 0; i < bars; i++) {
    const line = i * n / bars, next = (i + 1) * n / bars, ease = Math.min(1, Math.max(0, (age - i / bars * 280) / 400)), tall = Math.max(1, file.shape[i] * (h - 2) * (1 - (1 - ease) ** 3));
    g.fillStyle = next > first && line < last ? seen : now && next >= now.line && line < now.end ? own : rest;
    g.fillRect(i * step, h - tall, Math.max(1, step - 1), tall);
  }
  g.fillStyle = name;
  if (now) g.fillRect((now.line - 1) / n * w, 0, 1.5, h);
  if (view.found.length) {
    g.fillStyle = hit;
    let last = -9;
    view.foundLines ||= view.found.map(f => lineAt(file, f[0]));
    for (const line of view.foundLines) {
      const x = (line - 1) / n * w;
      if (x - last >= 2) g.fillRect(last = x, 0, 2, 9);
    }
  }
  if (app.grow) drawMap();
}
const scrub = e => {
  const line = mapLine(e.offsetX);
  scrollTo(0, Math.max(0, view.origin + (line - 1) * LINE - HEAD - (innerHeight - HEAD) * .3));
};
$('map').addEventListener('pointerdown', e => {
  if (e.button) return;
  $('map').setPointerCapture(e.pointerId);
  scrub(e);
});
$('map').addEventListener('pointermove', e => {
  if ($('map').hasPointerCapture(e.pointerId)) scrub(e);
  const line = mapLine(Math.max(0, e.offsetX)), at = functionAt(line), tip = $('tip');
  tip.hidden = false;
  tip.innerHTML = `<b>${escapeHTML(at?.name || '')}</b>${line.toLocaleString('pt-BR')}`;
  tip.style.left = Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, e.clientX - tip.offsetWidth / 2)) + 'px';
});
$('map').addEventListener('pointerleave', () => { $('tip').hidden = true; });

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
  if (line) line = Math.min(line, file.lines.length);
  if (end) end = Math.min(end, file.lines.length);
  const url = urlOf(path, line) + (end && end !== line ? '-L' + end : '');
  if (replace) history.replaceState(history.state, '', url);
  else history.pushState(null, '', url);
  const change = () => {
    if (visit !== app.visit) return;
    if (view.file !== file) {
      $('page').hidden = $('find').hidden = true;
      $('file').hidden = false;
      view.word = '';
      drawHeader(file);
      show(file, top);
      app.grow = calm.matches ? 0 : performance.now();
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
  };
  return view.file === file ? change() : swap(change);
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
addEventListener('popstate', e => {
  app.motion = 'back';
  route(e.state);
});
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
  const ext = file.companions.find(c => c[1] === file.path)?.[0] || '';
  $('name').textContent = baseName(file.path).slice(0, ext ? -ext.length : undefined);
  $('place').innerHTML = placeIcon(file.path);
  $('map').hidden = false;
  $('crumbs').innerHTML = crumbs(file.path) + '<a id="within"></a>';
  const seg = file.companions.length ? `<div class="seg">${file.companions.map(([name, path]) => path === file.path ? `<b>${name}</b>` : `<a href="${urlOf(path)}" title="Trocar (O)">${name}</a>`).join('')}</div>` : '';
  const arch = file.arches.length ? `<select id="arch" aria-label="Arquitetura">${file.arches.map(([name, path]) => `<option value="${escapeHTML(path)}"${path === file.path ? ' selected' : ''}>${name}</option>`).join('')}</select>` : '';
  $('variants').innerHTML = seg + arch;
  $('tools').innerHTML = `<button id="copy" title="Copiar a referência (Y)"></button>` + (app.head ? '<a class="out" target="_blank" rel="noreferrer">GitHub<svg viewBox="0 0 16 16"><path d="M5 11 11.5 4.5M6 4h6v6"/></svg></a>' : '');
  drawCopy();
}
const COPY = '<svg viewBox="0 0 16 16"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5"/></svg>', DONE = '<svg viewBox="0 0 16 16"><path d="m3 8.5 3.3 3.3L13 4.8"/></svg>';
const rangeText = (first, last) => view.range ? first + view.range[0] + (view.range[1] > view.range[0] ? last + view.range[1] : '') : '';
let copied;
function drawCopy() {
  const b = $('copy'), out = document.querySelector('#tools .out');
  if (!b || !view.file && !copied) return;
  if (!copied) b.innerHTML = COPY + (view.range ? `Copiar ${rangeText(':', '-')}` : 'Copiar caminho');
  if (out && view.file) out.href = `https://github.com/v8/v8/blob/${app.head}/${view.file.path}${rangeText('#L', '-L')}`;
}
async function copyPlace() {
  await navigator.clipboard.writeText(view.file.path + rangeText(':', '-'));
  if (!$('copy')) return;
  $('copy').innerHTML = DONE + 'Copiado';
  clearTimeout(copied);
  copied = setTimeout(() => { copied = 0; drawCopy(); }, 1400);
}
$('tools').addEventListener('click', e => { if (e.target.closest('#copy')) copyPlace(); });
$('variants').addEventListener('change', e => visit(urlOf(e.target.value)));

const HOUSEKEEPING = /^(OWNERS|DEPS|DIR_METADATA|COMMON_OWNERS)$/;
const opened = new Set(JSON.parse(sessionStorage.opened || '["src"]'));
const inside = (path, dir) => path === dir || path.startsWith(dir + '/');
app.marks = [];
$('all-bytecodes').innerHTML = icon('bytes');
$('toggle').innerHTML = icon('files');
$('toggle').ariaPressed = document.documentElement.classList.contains('side');
$('stages').innerHTML = RAIL.map(([name, label, dir]) => `<button data-dir="${dir}" data-name="${label}" aria-label="${label}">${icon(name)}</button>`).join('');
$('stages').addEventListener('click', e => {
  const dir = e.target.closest('button')?.dataset.dir;
  if (!dir || !app.dirs) return;
  if (!document.documentElement.classList.contains('side')) toggleSide();
  opened.add('src').add(dir);
  drawTree();
  const i = tree.items.findIndex(x => x.path === dir);
  tree.host.scrollTop = (i - tree.items[i].depth) * ROW;
  tree.render(true);
  pickStage(dir);
  if (calm.matches) return;
  for (const row of tree.inner.children) {
    const n = row.dataset.i - i;
    if (n >= 0 && n < 30) row.animate({ opacity: [0, 1], transform: ['translateX(-14px)', 'none'] }, { duration: 260, delay: n * 14, easing: EASE, fill: 'backwards' });
  }
});
const rail = { path: '', dir: '', on: null, box: null };
const cutOf = ([top, bottom]) => `inset(${top}px 0 ${$('spot').offsetHeight - bottom}px 0 round 10px)`;
function pickStage(dir) {
  rail.dir = dir;
  drawSide();
}
function drawSide() {
  const path = decodeURIComponent(location.pathname).slice(1).replace(/\/$/, '').replace(/^src\/ast\b/, 'src/parsing');
  if (rail.path !== path) rail.path = path, rail.dir = '';
  const stages = [...$('stages').children], all = $('all-bytecodes');
  const on = stages.find(b => rail.dir ? b.dataset.dir === rail.dir : within(path, b.dataset.dir)) || (path === 'bytecodes' ? all : null);
  for (const b of [...stages, all]) {
    b.classList.toggle('here', b === on);
    if (b === on) b.setAttribute('aria-current', 'true');
    else b.removeAttribute('aria-current');
  }
  const spot = $('spot'), was = rail.on, from = rail.box, to = on && [on.offsetTop, on.offsetTop + on.offsetHeight];
  rail.on = on;
  rail.box = to;
  spot.style.opacity = on ? 1 : 0;
  if (!on) return;
  const moving = spot.getAnimations().length ? getComputedStyle(spot).clipPath : '';
  spot.style.clipPath = cutOf(to);
  if (was === on || calm.matches || !document.documentElement.classList.contains('lively')) return;
  for (const a of spot.getAnimations()) a.cancel();
  if (from) {
    const down = to[0] > from[0], far = Math.min(1, Math.abs(to[0] - from[0]) / 400), duration = 380 + 160 * far;
    const reach = down ? [from[0] + (to[0] - from[0]) * .18, to[1] + 5] : [to[0] - 5, from[1] + (to[1] - from[1]) * .18];
    const settle = down ? [to[0] + 4, to[1] - 1] : [to[0] + 1, to[1] - 4];
    spot.animate([
      { clipPath: moving || cutOf(from), easing: 'cubic-bezier(.5, 0, .2, 1)' },
      { clipPath: cutOf(reach), offset: .42, easing: 'cubic-bezier(.4, 0, .1, 1)' },
      { clipPath: cutOf(settle), offset: .78, easing: 'ease-out' },
      { clipPath: cutOf(to) },
    ], { duration });
    const a = stages.indexOf(was), b = stages.indexOf(on), step = Math.sign(b - a);
    if (a >= 0 && b >= 0) for (let k = a + step, n = 1; k !== b; k += step, n++) {
      stages[k].firstElementChild.animate({ color: ['var(--soft)', '#fff', 'var(--soft)'], transform: ['none', `translateY(${step * 3}px)`, 'none'] }, { duration: 260, delay: duration * .34 * n / Math.abs(b - a), easing: 'ease-out' });
    }
  } else spot.animate({ clipPath: [cutOf([(to[0] + to[1]) / 2, (to[0] + to[1]) / 2]), cutOf(to)] }, { duration: 260, easing: EASE });
  drawIcon(on.firstElementChild, from ? 150 : 40);
}
function drawIcon(svg, delay) {
  svg.animate({ transform: ['scale(.8)', 'scale(1.1)', 'none'] }, { duration: 420, delay, easing: 'ease-out', fill: 'backwards' });
  [...svg.querySelectorAll('path, circle, rect')].filter(x => !x.matches('.solid, .dot')).forEach((x, i) => {
    const size = Math.ceil(x.getTotalLength()) + 1;
    x.animate({ strokeDasharray: [`${size} ${size}`, `${size} ${size}`], strokeDashoffset: [size, 0] }, { duration: 460, delay: delay + i * 45, easing: 'cubic-bezier(.5, 0, .2, 1)', fill: 'backwards' });
  });
}
addEventListener('resize', drawSide);

const FAMILY = /^(.+?)(-inl\.h|\.(?:cc|h|tq|c|cpp))$/;
const RANK = ['.cc', '.cpp', '.c', '.tq', '.h', '-inl.h'];
function familiesOf(paths) {
  const groups = new Map();
  for (const p of paths) {
    const [, stem, ext] = FAMILY.exec(baseName(p)) || [, baseName(p), ''], key = dirName(p) + (ext ? '' : '/') + stem;
    groups.has(key) ? groups.get(key).push([ext, p]) : groups.set(key, [[ext, p]]);
  }
  return [...groups].map(([key, files]) => {
    files.sort((a, b) => RANK.indexOf(a[0]) - RANK.indexOf(b[0]));
    return { path: files[0][1], files, label: files.length > 1 ? baseName(key) : baseName(files[0][1]) };
  });
}
const essentials = new Map(Object.entries(ESSENTIALS).flatMap(([dir, list]) => list.map(([name, what], i) => [`${dir}/${name}`, { dir, name, what, i }])));
const essentialsOf = dir => (ESSENTIALS[dir] || []).map(([name, what]) => ({ path: `${dir}/${name}`, name, what })).filter(x => app.set.has(x.path));
const ARCH = /^(arm|arm64|ia32|x64|riscv|loong64|mips64|ppc|s390)$/;
const late = path => !byName() && ARCH.test(baseName(path));
const byName = () => localStorage.order === 'name';
const stemOf = path => FAMILY.exec(baseName(path))?.[1] || baseName(path);
const weights = new Map(), weighing = new Map();
async function gather(dir, names, ask, keep) {
  const r = await ask('');
  if (r.total <= r.shown) return keep(r);
  const split = async (prefix, list) => {
    let size = prefix.length;
    while (list[0].length > size && list.every(name => name[size] === list[0][size])) size++;
    const next = Map.groupBy(list, name => name.slice(0, size + 1));
    await Promise.all([...next].map(async ([start, group]) => {
      const r = await ask(start);
      return r.total <= r.shown || start.length > 24 || group.every(name => name === start) ? keep(r) : split(start, group);
    }));
  };
  await split('', names);
}
function weigh(dir) {
  if (weighing.has(dir)) return weighing.get(dir);
  const files = app.dirs?.get(dir)?.files;
  if (!files || !/^(src|include)(\/|$)/.test(dir)) return Promise.resolve();
  const names = files.map(baseName), uses = new Map(), bodies = new Map();
  const add = (map, path, n) => map.set(stemOf(path), (map.get(stemOf(path)) || 0) + n);
  const plain = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const work = Promise.all([
    gather(dir, names, start => getJSON('search', { q: `#include "${plain(dir + '/' + start)}[^/"]*"`, re: true, case: true }), r => {
      for (const f of r.files) for (const h of f.hits) add(uses, /"([^"]+)"/.exec(h[3])?.[1] || '', 1);
    }),
    gather(dir, names, start => getJSON('search', { q: '^\\}', re: true, path: `${dir}/${start}` }), r => {
      for (const f of r.files) if (dirName(f.path) === dir + '/') add(bodies, f.path, f.hits.length);
    }),
  ]).then(() => {
    for (const path of files) {
      const stem = stemOf(path);
      weights.set(path, HOUSEKEEPING.test(baseName(path)) ? -1 : Math.log2(1 + (uses.get(stem) || 0)) + Math.log2(1 + (bodies.get(stem) || 0)));
    }
    if (byName()) return;
    if (opened.has(dir)) drawTree();
    if (app.listing === dir) drawListing();
  }).catch(() => { weighing.delete(dir); });
  weighing.set(dir, work);
  return work;
}
const soon = (work, ms) => Promise.race([work.then(() => true), new Promise(done => setTimeout(done, ms, false))]);
const weightOf = path => essentials.has(path) ? 100 - essentials.get(path).i : weights.get(path) ?? 0;
function inOrder(families) {
  if (byName()) return families.map(x => [stemOf(x.path).toLowerCase(), x]).sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0).map(x => x[1]);
  const top = new Map(families.map(x => [x, Math.max(...x.files.map(f => weightOf(f[1])))]));
  return families.map((x, i) => ({ ...x, essential: top.get(x) > 50, rank: top.get(x), i })).sort((a, b) => b.rank - a.rank || a.i - b.i);
}
const orderSwitch = () => `<div class="order" role="group" aria-label="Ordem dos arquivos"><button data-order="weight" aria-pressed="${!byName()}" title="Essenciais primeiro, depois os mais usados e com mais código">Relevância</button><button data-order="name" aria-pressed="${byName()}">A–Z</button></div>`;
function setOrder(order) {
  localStorage.order = order;
  for (const b of document.querySelectorAll('[data-order]')) b.setAttribute('aria-pressed', b.dataset.order === order);
  drawTree();
  if (location.pathname === '/search') runSearch();
  else if (app.listing) drawListing();
}
document.addEventListener('click', e => {
  const order = e.target.closest('[data-order]')?.dataset.order;
  if (order) setOrder(order);
});
const extLinks = (files, but) => files.filter(f => f[1] !== but).map(([ext, p]) => `<a class="ext-${tintOf(p)}" href="${urlOf(p)}">${ext}</a>`).join('');
const TINTS = { cc: 'cc', cpp: 'cc', c: 'cc', h: 'h', tq: 'tq' };
const tintOf = name => TINTS[name.slice(name.lastIndexOf('.') + 1)] || 'other';
const tinted = name => {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? `${escapeHTML(name.slice(0, dot))}<i class="ext-${tintOf(name)}">${escapeHTML(name.slice(dot))}</i>` : escapeHTML(name);
};
const prefixed = (label, path) => {
  const prefix = baseName(dirName(path).slice(0, -1)) + '-';
  return label.startsWith(prefix) ? `<em>${escapeHTML(prefix)}</em>${tinted(label.slice(prefix.length))}` : tinted(label);
};
const ROW = 30;
const CHEVRON = '<svg class="chevron" viewBox="0 0 16 16"><path d="M6 3.5 10.5 8 6 12.5"/></svg>';
function markOf(x) {
  const mine = app.marks.filter(m => x.dir ? within(m.path, x.path) : x.files.some(f => f[1] === m.path));
  const m = mine.find(m => m.label !== 'Declaração' && m.label !== 'Emissão') || mine[0];
  return m && (!x.dir || x.path !== 'src' && !opened.has(x.path)) ? `<a class="mark" href="${urlOf(m.path, m.line)}" title="${escapeHTML(app.tier)}, ${escapeHTML(m.label)}">${m.line}</a>` : '';
}
const tree = new List($('tree'), ROW, (x, i) => {
  if (x.section) return ['section', `<div>${x.label}</div>`, ''];
  const near = x.depth && tree.active >= 0 && x.parent === tree.items[tree.active].parent;
  const guides = x.depth ? `<s${near ? ' class="near"' : ''} style="width:${x.depth * 16}px"></s>` : '', mark = markOf(x), pad = `style="padding-left:${6 + x.depth * 16}px"`;
  if (x.dir) {
    const open = opened.has(x.path);
    return [open ? 'dir open' : 'dir', `<div ${pad}>${CHEVRON}${icon(FOLDER_ICONS[x.path] || (open ? 'unfolded' : 'folder'))}<span>${escapeHTML(x.label)}</span><small>${x.path === LIFTED ? 'em compiler' : KNOWN_AS[x.path] || ''}</small>${mark}</div>${guides}`, x.path];
  }
  const many = x.files.length > 1, on = i === tree.active;
  return [x.edge ? 'edge' : '', `<div ${pad}>${many ? icon('pair') : fileIcon(x.path)}<a href="${urlOf(x.path)}" tabindex="-1">${prefixed(on ? baseName(x.path) : x.label, x.path)}</a>${many ? `<small>${extLinks(x.files, on ? x.path : '')}</small>` : ''}${mark}</div>${guides}`, x.path + (x.essential && essentials.has(x.files.find(f => essentials.has(f[1]))?.[1]) ? '\n' + essentials.get(x.files.find(f => essentials.has(f[1]))[1]).what : '')];
}, (x, e, i) => {
  if (x.section) return;
  if (!x.dir) return e.type === 'keydown' && visit(urlOf(x.path));
  if (e.target.closest?.('a')) return;
  const arrow = e.target.closest?.('.row')?.querySelector('.chevron').getBoundingClientRect();
  const url = `/${x.path}/`;
  if (arrow && e.clientX > arrow.left - 4 && e.clientX < arrow.right + 4 || !app.dirs.has(x.path) || decodeURIComponent(location.pathname) === url) return toggleFolder(x);
  if (!opened.has(x.path)) toggleFolder(x);
  visit(url);
});
tree.move = d => {
  let i = tree.active + d;
  if (tree.items[i]?.section) i += d;
  if (tree.items[i]) tree.activate(i);
};
tree.pad = i => tree.items[i].depth * ROW;
$('tree').insertAdjacentHTML('afterbegin', '<div id="trunk"></div><div id="pill"></div>');
const paintRows = tree.render.bind(tree);
let trunkIs;
tree.render = force => {
  paintRows(force);
  $('pill').style.opacity = tree.active < 0 ? 0 : 1;
  if (tree.active >= 0) $('pill').style.transform = `translateY(${tree.active * ROW + 1}px)`;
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
  const before = new Map([...tree.inner.children].map(row => [tree.items[row.dataset.i], row.offsetTop]).map(([y, top]) => [y.path || y.label, top]));
  if (!opened.delete(x.path)) opened.add(x.path);
  drawTree();
  if (calm.matches) return;
  for (const row of tree.inner.children) {
    const y = tree.items[row.dataset.i], was = before.get(y.path || y.label);
    if (was === row.offsetTop) continue;
    row.animate(was === undefined ? { opacity: [0, 1], transform: ['translateY(-10px)', 'none'] } : { transform: [`translateY(${was - row.offsetTop}px)`, 'none'] }, { duration: 220, easing: EASE });
  }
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
    const sub = (x, deep) => folder(x, baseName(x), deep, () => walk(x, deep + 1));
    if (path === 'src') {
      const left = new Set(dirs);
      for (const [label, names] of [...SECTIONS, ['Infraestrutura', null]]) {
        items.push({ section: true, label, depth, path: '' });
        for (const x of names ? names.map(n => 'src/' + n).filter(x => left.has(x) || x === LIFTED && app.dirs.has(x)) : [...left]) left.delete(x), sub(x, depth);
      }
    } else for (const x of dirs) if (x !== LIFTED && !late(x)) sub(x, depth);
    const list = inOrder(familiesOf(d.files.filter(f => f === app.at || !HOUSEKEEPING.test(baseName(f)))));
    if (!byName() && path && !weights.has(d.files[0]) && !weighing.has(path)) weigh(path);
    list.forEach((x, i) => { if (x.essential && list[i + 1] && !list[i + 1].essential) x.edge = true; });
    for (const x of list) {
      if (x.files.some(f => f[1] === app.at)) x.path = app.at;
      items.push({ ...x, depth });
    }
    if (path !== 'src') for (const x of dirs) if (late(x)) sub(x, depth);
  };
  walk('', 0);
  const last = [];
  items.forEach((x, i) => {
    x.parent = x.depth ? last[x.depth - 1] : -1;
    last[x.depth] = i;
  });
  tree.set(items, app.at ? items.findIndex(x => x.path === app.at) : -1, true);
}
function revealInTree(path) {
  app.at = path;
  if (!app.dirs) return;
  const parts = path.split('/');
  for (let i = 1; i < parts.length + app.dirs.has(path); i++) {
    const dir = parts.slice(0, i).join('/');
    if (within(path, dir)) opened.add(dir);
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

const sizeOf = path => {
  const d = app.dirs.get(path);
  return d.size ??= d.files.length + d.dirs.reduce((n, p) => n + sizeOf(p), 0);
};
function drawListing() {
  const path = app.listing, d = app.dirs.get(path), host = $('listing');
  if (!d || !host) return;
  if (!byName() && !weights.has(d.files[0])) weigh(path);
  const folder = p => `<li><a class="dir" href="/${escapeHTML(p)}/">${icon(FOLDER_ICONS[p] || 'folder')}<span>${escapeHTML(baseName(p))}</span><small>${KNOWN_AS[p] || ''}</small><em>${count(sizeOf(p), 'arquivo', 'arquivos')}</em></a></li>`;
  host.innerHTML = `${path ? `<li><a href="/${escapeHTML(path.slice(0, Math.max(0, path.lastIndexOf('/'))))}${path.includes('/') ? '/' : ''}">${icon('up')}<span>..</span></a></li>` : ''}
    ${d.dirs.filter(p => !late(p)).map(folder).join('')}
    ${inOrder(familiesOf(d.files)).map(x => `<li><a href="${urlOf(x.path)}">${x.files.length > 1 ? icon('pair') : fileIcon(x.path)}<span>${tinted(x.label)}</span></a>${x.files.length > 1 ? `<nav>${extLinks(x.files)}</nav>` : ''}</li>`).join('')}
    ${d.dirs.filter(late).map(folder).join('')}`;
}
function drawView() {
  const view = localStorage.view === 'rows' ? 'rows' : 'cols';
  $('listing').classList.toggle('cols', view === 'cols');
  for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', b.dataset.view === view);
}
$('tools').addEventListener('click', e => {
  const view = e.target.closest('[data-view]')?.dataset.view;
  if (!view) return;
  localStorage.view = view;
  swap(drawView, 'journey');
});
async function directory(path, top) {
  const visit = ++app.visit;
  await booted;
  if (visit !== app.visit) return;
  const d = app.dirs.get(path);
  if (!d) return page(`<h1>Pasta não encontrada</h1><p>${escapeHTML(path)} não existe nesta revisão.</p>`, 'Não encontrada');
  if (!byName()) await soon(weigh(path), 150);
  if (visit !== app.visit) return;
  const stage = STAGES.find(([, , files]) => dirName(files[0]) === path + '/');
  return swap(() => {
    if (visit !== app.visit) return;
    const key = essentialsOf(path);
    page(`<h1>${escapeHTML(baseName(path))}</h1>
    ${stage ? `<p class="lead">${stage[1]}.</p>` : ''}
    ${key.length ? `<h2 class="part">Essenciais</h2><ul id="essentials">${key.map(x => `<li><a href="${urlOf(x.path)}">${fileIcon(x.path)}<b>${tinted(x.name)}</b><span>${escapeHTML(x.what)}</span></a></li>`).join('')}</ul><h2 class="part">Tudo em ${escapeHTML(baseName(path))}</h2>` : ''}
    <ul id="listing" class="names listing"></ul>`, path, top, crumbs(path));
    app.listing = path;
    drawListing();
    $('tools').innerHTML = orderSwitch() + `<div class="views">${[['cols', 'Colunas'], ['rows', 'Lista']].map(([view, name]) => `<button data-view="${view}" title="${name}" aria-label="${name}">${icon(view)}</button>`).join('')}</div>`;
    if (top) scrollTo(0, top);
    drawView();
    revealInTree(path);
  });
}

async function home(top) {
  const visit = ++app.visit;
  const [code, name] = JOURNEYS.find(j => j[1] === sessionStorage.journey) || JOURNEYS[0];
  const [body] = await Promise.all([journey(name), booted]);
  if (visit !== app.visit) return;
  return swap(() => {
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
  });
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
  swap(() => {
    if (visit !== app.visit || sessionStorage.journey !== name) return;
    $('journey').innerHTML = body;
    markTiers(name);
    $('expression').textContent = b.firstChild.textContent;
    for (const x of document.querySelectorAll('[data-journey]')) x.setAttribute('aria-pressed', x === b);
  }, 'journey');
});

async function bytecodes(top) {
  const visit = ++app.visit;
  await booted;
  if (visit !== app.visit) return;
  const usual = app.bytecodes.map(b => b[0]).filter(n => !/^(Star\d|DebugBreak|Wide|ExtraWide|Illegal)/.test(n));
  const groups = Map.groupBy(usual, n => FAMILIES.find(([, re]) => re.test(n))[0]);
  return swap(() => visit === app.visit && page(`<h1>Bytecodes</h1><p class="lead">As instruções que o Ignition executa. Cada uma leva à implementação dela em todos os compiladores.</p>
    ${FAMILIES.filter(([f]) => groups.has(f)).map(([f]) => `<h2>${f}</h2><ul class="names">${groups.get(f).map(n => `<li><a href="${symbolURL(n)}">${n}</a></li>`).join('')}</ul>`).join('')}`, 'Bytecodes', top));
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
  return swap(() => {
    if (visit !== app.visit) return;
    page(`<h1 class="quiet">${escapeHTML(name)}</h1>
    <p class="lead">${s.trail ? `${escapeHTML(s.trail.title)}. Abaixo, o código de cada etapa por onde ele passa.` : s.defs.length ? `Definido em ${count(new Set(s.defs.filter(mine).map(d => d.path)).size, 'arquivo', 'arquivos')}.` : 'Sem definição no índice, só usos.'}</p>
    ${steps.length ? `<div class="steps">${steps.map((x, i) => stepFiles[i] ? excerpt(stepFiles[i], x.line, 28, 0, x.label, TIERS[x.label] || x.note) : '').join('')}</div>` : ''}
    ${shown.map((d, i) => defFiles[i] ? excerpt(defFiles[i], d.line, 28, d.end, scope(d) || d.kind) : '').join('')}
    ${others.length ? `<h2>${steps.length || shown.length ? 'Outras definições' : 'Definições'}</h2><ul class="others">${others.map(d => `<li><a href="${urlOf(d.path, d.line)}">${escapeHTML(scope(d) || d.kind)}</a>${d.decl ? ' declaração' : ''} <span>${escapeHTML(d.path)}</span></li>`).join('')}</ul>` : ''}
    <h2>${count(uses, 'uso', 'usos')}</h2>
    <label class="option"><input type="checkbox" id="everywhere"${all ? ' checked' : ''}> Incluir testes e outras arquiteturas</label>
    ${drawFiles(layers, 300, true)}`, name, top);
    const code = name.replace(/^(Visit|k)(?=[A-Z])/, '');
    if (app.bytecodes.some(b => b[0] === code)) markTiers(code);
  });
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
function entriesOf(file) {
  if (file.entries) return file.entries;
  const open = [];
  return file.entries = file.outline.filter(s => s.kind !== 'namespace').map(s => {
    while (open.length && open[open.length - 1].end < s.line) open.pop();
    const last = s.scope.split('::').pop();
    const entry = { ...s, depth: Math.min(open.length, 4), owner: !open.length && /^[A-Z]/.test(last) ? last : '' };
    if (s.end > s.line) open.push(s);
    return entry;
  });
}
function drawOutline() {
  const { file } = view;
  if (!file) return;
  entriesOf(file);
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
  const s = items[lo - 1], where = $('within');
  app.within = s?.line || 0;
  if (where) {
    const owner = s?.scope.split('::').pop();
    where.innerHTML = s ? `${/^[A-Z]/.test(owner) ? escapeHTML(owner) + '::' : ''}<b>${escapeHTML(s.name)}</b>` : '';
    if (s) where.href = urlOf(view.file.path, s.line);
  }
  markTiers(s && /^Visit[A-Z]/.test(s.name) ? s.name.slice(5) : s?.kind === 'handler' ? s.name : '');
}

const columnOf = at => at.col === undefined ? {} : { col: at.col };
async function follow(at, from, apart) {
  let target;
  if (at.include) {
    const path = [at.name, 'include/' + at.name, dirName(from) + at.name, 'src/' + at.name].find(p => app.set.has(p));
    if (!path) return;
    target = urlOf(path);
  } else {
    const where = { qual: at.qual, path: from, line: at.line };
    const defs = await getJSON('def', { name: at.name, ...where, ...columnOf(at) }).catch(() => []);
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
  const defs = await getJSON('def', { name: at.name, qual: at.qual, path: from, line: at.line, ...columnOf(at) }).catch(() => []);
  const d = defs.find(d => d.path !== from || d.line !== at.line);
  if (!d || hoverAt !== key) return;
  const file = await load(d.path);
  if (hoverAt !== key) return;
  const others = defs.filter(x => x !== d && !x.exact && (x.path !== from || x.line !== at.line));
  card.innerHTML = `<pre>${snippet(file, d.line, extent(file, d.line, d.end)[1], 12)}</pre>${others.length ? `<p class="others">Também pode ser ${others.map(x => `<a href="${urlOf(x.path, x.line)}">${escapeHTML(x.scope.split('::').pop() || baseName(x.path))}</a>`).join('')}</p>` : ''}<p><a href="${urlOf(d.path, d.line)}">${escapeHTML(d.path)}</a><a href="${symbolURL(at.name, { qual: at.qual, path: from, line: at.line })}">Ver usos</a></p>`;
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
  drawMap();
  $('find-count').textContent = $('find-input').value ? total ? `${view.foundNow + 1} de ${total}` : 'Nada' : '';
  repaintMarks();
}
const placeFind = () => { $('find').style.right = Math.max(12, innerWidth - $('column').getBoundingClientRect().right + 12) + 'px'; };
addEventListener('resize', () => { if (!$('find').hidden) placeFind(); });
function openFind() {
  const selected = getSelection().toString();
  $('find').hidden = false;
  placeFind();
  if (selected && !selected.includes('\n')) $('find-input').value = selected;
  $('find-input').select();
  findAll($('find-input').value);
  updateFind();
}
function closeFind() {
  $('find').hidden = true;
  findAll('');
  drawMap();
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
function rankFiles(q) {
  const hits = [], loose = [];
  q = q.toLowerCase().replace(/\s+/g, '');
  for (let i = 0; i < app.files.length; i++) {
    const n = scoreFile(q, i);
    if (n >= 0) (app.lower[i].includes(q) ? hits : loose).push([n, app.files[i]]);
  }
  return [q, (hits.length ? hits : loose).sort((a, b) => b[0] - a[0])];
}
async function matchFiles(name) {
  const [q, hits] = rankFiles(name), asked = $('q').value.trim();
  const work = Promise.all([...new Set(hits.slice(0, 300).map(([, path]) => dirName(path).slice(0, -1)))].slice(0, 8).map(weigh));
  if (!await soon(work, 150)) work.then(() => { if (location.pathname === '/search' && $('q').value.trim() === asked) runSearch(app.chosen); });
  const full = ([n, path]) => n + (stemOf(path).toLowerCase() === q || baseName(path).toLowerCase() === q ? 400 : 0) + (essentials.has(path) ? 160 : Math.max(-2, weights.get(path) ?? 0) * 8);
  return hits.map(x => [full(x), x[1]]).sort((a, b) => b[0] - a[0]).map(([, path]) => path);
}
const subsystem = q => {
  const low = q.toLowerCase().replace(/^src\/|\/$/g, '');
  if (low.length < 3) return '';
  const names = dir => [baseName(dir), KNOWN_AS[dir] || ''].map(x => x.toLowerCase());
  return Object.keys(ESSENTIALS).find(dir => names(dir).includes(low)) || Object.keys(ESSENTIALS).find(dir => names(dir).some(x => x.startsWith(low) && low.length > x.length * .6)) || '';
};


const CITED = /([\w./+-]+\.(?:cc|cpp|c|h|tq|js|mjs|py|gn|gni|md))(?::|#L|\(|\s+(?:linha\s+|line\s+|L)?)(\d+)(?:-L?(\d+))?/;
function locator(q) {
  let m = /^([^\s@]*)@([\w~:$]*)$/.exec(q);
  if (m) return { name: m[1], inner: m[2] };
  m = /^([^\s:#@()]*)(?::|#L?)(\d*)(?:-L?(\d*)|:\d*)?:?$/.exec(q);
  if (m && !m[2] && m[1] && !m[1].includes('.')) m = null;
  m ||= CITED.exec(q);
  return m && { name: m[1], line: +m[2] || 0, end: +m[3] || 0 };
}
const lastFile = () => app.last || recent().find(p => app.set.has(p));
async function filesNamed(name) {
  if (!name) return lastFile() ? [lastFile()] : [];
  const parts = name.split('/').filter(x => x && x !== '.' && x !== '..');
  if (parts.length > 1) for (let i = 0; i < parts.length; i++) {
    const path = parts.slice(i).join('/');
    if (app.set.has(path)) return [path];
  }
  return (await matchFiles(parts.join('/'))).slice(0, 10);
}
function foldersNamed(name, limit) {
  const q = name.toLowerCase().replace(/^\/|\/$/g, '');
  return q.length < 2 ? [] : [...app.dirs.keys()].filter(d => d && (q.includes('/') ? `/${d}`.includes('/' + q) : baseName(d).startsWith(q)))
    .sort((a, b) => b.startsWith('src') - a.startsWith('src') || a.length - b.length).slice(0, limit)
    .map(d => ({ icon: icon(FOLDER_ICONS[d] || 'folder'), href: `/${d}/`, name: baseName(d) + '/', note: dirName(d).slice(0, -1) }));
}
function innerChoices(file, q) {
  const low = q.toLowerCase(), full = s => `${s.scope}::${s.name}`.toLowerCase();
  const list = entriesOf(file).filter(s => full(s).includes(low));
  if (low) list.sort((a, b) => b.name.toLowerCase().startsWith(low) - a.name.toLowerCase().startsWith(low));
  return list.slice(0, 200).map(s => ({ icon: symbolIcon(s.kind), href: urlOf(file.path, s.line), name: s.name, note: `${s.owner ? s.owner + ', ' : ''}linha ${s.line}` }));
}
async function peek(a) {
  const host = $('peek'), turn = app.peeked = (app.peeked || 0) + 1;
  if (!host) return;
  if (!a) return host.replaceChildren();
  const path = decodeURIComponent(a.pathname).slice(1), range = /^#L(\d+)(?:-L(\d+))?/.exec(a.hash);
  if (path.endsWith('/')) {
    const d = app.dirs.get(path.slice(0, -1));
    host.innerHTML = `<p><b>${escapeHTML(path.slice(0, -1))}</b><span>${count(sizeOf(path.slice(0, -1)), 'arquivo', 'arquivos')}</span></p><ul>${d.dirs.map(x => `<li><a href="/${escapeHTML(x)}/">${icon(FOLDER_ICONS[x] || 'folder')}${escapeHTML(baseName(x))}</a></li>`).join('')}${familiesOf(d.files).map(x => `<li><a href="${urlOf(x.path)}">${x.files.length > 1 ? icon('pair') : fileIcon(x.path)}${escapeHTML(x.label)}</a></li>`).slice(0, 60).join('')}</ul>`;
    return;
  }
  const file = await Promise.resolve(load(path)).catch(() => null);
  if (!file || turn !== app.peeked || !host.isConnected) return;
  const total = file.lines.length, line = Math.min(+range?.[1] || 1, total), end = Math.min(+range?.[2] || line, total);
  const start = range ? line - 8 : (entriesOf(file).find(s => s.kind !== 'macro')?.line || 1) - 3;
  const from = Math.max(1, Math.min(start, total - 26)), to = Math.min(total, from + 26);
  const at = range && entriesOf(file).findLast(s => s.line <= line && s.end >= line && s.end > s.line);
  host.innerHTML = `<p><b>${escapeHTML(at?.name || baseName(path))}</b><span>${!range ? count(total, 'linha', 'linhas') : `${+range[1] > total ? 'o arquivo termina na linha' : 'linha'} ${line.toLocaleString('pt-BR')} de ${total.toLocaleString('pt-BR')}`}</span></p><pre>${Array.from({ length: to - from + 1 }, (_, i) => {
    const n = from + i, start = lineStart(file, n);
    return `<a href="${urlOf(path, n)}"${range && n >= line && n <= end ? ' class="aim"' : ''}><span>${n}</span>${paint(file, start, start + lineText(file, n).length)}</a>`;
  }).join('')}</pre>`;
}
function ask(text) {
  hideCard();
  if (!document.documentElement.classList.contains('side')) toggleSide();
  $('q').value = text;
  $('q').focus();
  $('q').setSelectionRange(text.length, text.length);
  $('q').dispatchEvent(new Event('input'));
}
function stepFunction(by) {
  const list = entriesOf(view.file).filter(s => s.end > s.line && !/class|struct|enum|shape/.test(s.kind));
  const now = view.range?.[0] || app.within || 0;
  const next = by > 0 ? list.find(s => s.line > now) : list.findLast(s => s.line < now);
  if (next) go(view.file.path, next.line, { replace: true });
}
document.addEventListener('click', e => {
  if (e.target.closest('#more-files')) {
    app.most += 40;
    return runSearch();
  }
  if (e.target.closest('#to-lines')) return $('options').scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth' });
  const b = e.target.closest('[data-try]');
  if (b) ask(b.dataset.try);
});
$('percent').onclick = () => ask(':');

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
  app.shown = true;
  drawSearch(p);
  $('q').focus();
  await runSearch();
  if (top) scrollTo(0, top);
}
const KINDS = { function: 'função', class: 'classe', enumerator: 'valor de enum', member: 'campo', variable: 'variável', typedef: 'tipo', using: 'tipo', alias: 'tipo', type: 'tipo', builtin: 'builtin', namespace: 'namespace' };
function lit(name, q) {
  const low = name.toLowerCase(), want = (q || '').toLowerCase().replace(/\s+/g, ''), at = want ? low.indexOf(want) : -1;
  if (!want) return escapeHTML(name);
  if (at >= 0) return `${escapeHTML(name.slice(0, at))}<u>${escapeHTML(name.slice(at, at + want.length))}</u>${escapeHTML(name.slice(at + want.length))}`;
  let k = 0, html = '';
  for (let i = 0; i < name.length; i++) html += k < want.length && low[i] === want[k] ? (k++, `<u>${escapeHTML(name[i])}</u>`) : escapeHTML(name[i]);
  return k === want.length ? html : escapeHTML(name);
}
function choices(items, q) {
  return `<ul class="results">${items.map(x => `<li${x.tall ? ' class="tall"' : ''}><a href="${x.href}">${x.icon || fileIcon(x.name.replace(/:.*/, ''))}<b>${lit(x.name, q)}</b> <span>${escapeHTML(x.note)}</span></a>${x.others ? `<nav>${x.others}</nav>` : ''}</li>`).join('')}</ul>`;
}
const symbolIcon = kind => icon(/class|struct|shape/.test(kind) ? 'cube' : /function|builtin|macro/.test(kind) ? 'code' : kind === 'bytecode' ? 'bytes' : 'hash');
const fileChoice = line => ({ path }) => ({ href: urlOf(path, line), name: baseName(path), note: dirName(path).slice(0, -1) });
async function runSearch(keep) {
  searchAbort?.abort();
  const { signal } = searchAbort = new AbortController();
  const p = searchParams(), q = p.q.trim();
  $('tools').innerHTML = '';
  const entitle = text => { $('asked').textContent = $('name').textContent = text; };
  entitle(q || 'Procurar');
  history.replaceState(history.state, '', '/search?' + query(p));
  const link = /(?:\/blob\/[^/]+\/|\+\/[^:]+:(?:v8\/)?)([\w./+-]+)/.exec(q);
  const only = (html, look) => { $('found').classList.toggle('peeking', !!look); $('found').innerHTML = look ? `<div>${html}</div><div id="peek"></div>` : html; $('options').hidden = true; $('spread').innerHTML = $('lines').innerHTML = ''; choose(0); };
  if (link) return only(choices([fileChoice(+(/(?:#L?|;l=)(\d+)/.exec(q)?.[1] || 0))({ path: link[1] })]));
  await booted;
  if (signal.aborted) return;
  if (!q) {
    const list = recent().filter(x => app.set.has(x)).slice(0, 12);
    const near = lastFile() || 'src/heap/heap.cc', sample = baseName(near);
    const tips = [[`${sample}:120`, 'abre o arquivo na linha'], [`${sample}:120-140`, 'marca um trecho'], [`${sample}@`, 'funções e classes do arquivo'], [':', 'linha no último arquivo', ':'], ['@', 'função no último arquivo', '@'], ['src/heap/', 'abre uma pasta']];
    return only(`${list.length ? `<div><h2>Abertos há pouco</h2>${choices(list.map(path => ({ path })).map(fileChoice(0)))}</div>` : ''}<div><h2>Vá direto</h2><ul class="tips">${tips.map(([text, what, key]) => `<li><button data-try="${escapeHTML(text)}"><b>${escapeHTML(text)}</b><span>${what}</span>${key ? `<kbd>${key}</kbd>` : ''}</button></li>`).join('')}</ul><p>Também dá para colar um link do GitHub ou uma linha de erro do compilador. Lendo um arquivo, <kbd>[</kbd> e <kbd>]</kbd> pulam entre funções.</p></div>`);
  }
  const place = p.re ? null : locator(q), paths = place ? await filesNamed(place.name) : [];
  if (signal.aborted) return;
  if (paths.length && place.inner !== undefined) {
    const file = await Promise.resolve(load(paths[0])).catch(() => null);
    if (signal.aborted) return;
    if (!place.inner) entitle(`Dentro de ${baseName(paths[0])}`);
    const list = file ? innerChoices(file, place.inner) : [];
    return only(list.length ? choices(list, place.inner.split(':').pop()) : `<p class="lead">Nada com esse nome em ${escapeHTML(baseName(paths[0]))}.</p>`, list.length);
  }
  if (paths.length) {
    if (!place.line && !place.name) entitle(`Linha de ${baseName(paths[0])}`);
    const { line, end } = place;
    return only(choices(paths.map(path => ({ href: urlOf(path, line) + (end > line ? '-L' + end : ''), name: baseName(path) + (line ? ':' + line + (end > line ? '-' + end : '') : ''), note: dirName(path).slice(0, -1) }))), true);
  }
  const folders = p.re ? [] : foldersNamed(q, q.endsWith('/') ? 12 : 4);
  if (q.endsWith('/') && folders.length) return only(choices(folders), true);
  const name = q;
  const all = p.re ? [] : await matchFiles(name), part = p.re ? '' : subsystem(name), key = essentialsOf(part);
  if (signal.aborted) return;
  if (app.asked !== q) app.asked = q, app.most = 8;
  const rest = familiesOf(all.filter(path => !key.some(x => x.path === path)));
  if (byName()) rest.sort((a, b) => a.label.localeCompare(b.label));
  const files = rest.slice(0, app.most);
  const [symbols, text] = await Promise.all([
    p.re || /[/.]|-/.test(name) ? [] : getJSON('symbols', { q: name }, signal).catch(() => []),
    q.length < 2 ? null : getJSON('search', p, signal).catch(e => ({ failed: e.message })),
  ]);
  if (signal.aborted || !$('found')) return;
  const some = symbols.slice(0, 8).map(x => ({ icon: symbolIcon(x.kind), href: urlOf(x.path, x.line), name: x.name, note: `${KINDS[x.kind] || x.kind} em ${baseName(x.path)}` }));
  const groups = [[`Essenciais de ${/^[A-Z]/.test(KNOWN_AS[part]) ? KNOWN_AS[part] : baseName(part)}`, key.map(x => ({ href: urlOf(x.path), name: x.name, note: x.what, tall: true })), name], ['Símbolos', some, name], ['Arquivos', files.map(x => ({ ...fileChoice(0)(x), others: x.files.length > 1 ? extLinks(x.files, x.path) : '' })), name], ['Pastas', folders, name]].filter(([, items]) => items.length);
  if (/[/.]|-/.test(name)) groups.sort((a, b) => (b[0] === 'Arquivos') - (a[0] === 'Arquivos'));
  $('found').classList.toggle('peeking', !!groups.length);
  $('found').innerHTML = groups.length ? `<div>${groups.map(([title, items, q]) => `<div class="group"><h2>${title}</h2>${title === 'Arquivos' ? orderSwitch() : ''}</div>${choices(items, q)}${title === 'Arquivos' && rest.length > files.length ? `<button id="more-files">Mostrar mais ${Math.min(40, rest.length - files.length)} de ${(rest.length - files.length).toLocaleString('pt-BR')}</button>` : ''}`).join('')}</div><div id="peek"></div>` : '';
  $('options').hidden = !text;
  if (text?.failed) $('status').textContent = p.re ? 'Regex inválida: ' + text.failed.split('\n').pop().replace('error: ', '') : 'A busca falhou. O servidor ainda está rodando?';
  else if (text) $('status').textContent = text.total ? `${count(text.total, 'linha', 'linhas')} de código` + (text.shown < text.total ? `, as primeiras ${text.shown.toLocaleString('pt-BR')} abaixo` : '') : 'Nenhuma linha de código';
  const hits = files => files.reduce((n, f) => n + f.hits.length, 0);
  app.layers = new Map([...Map.groupBy(text?.files || [], f => f.layer)].sort((a, b) => hits(b[1]) - hits(a[1])));
  $('tools').innerHTML = text?.total && groups.length ? `<button id="to-lines">${count(text.total, 'linha', 'linhas')} de código<svg viewBox="0 0 16 16"><path d="M8 3v9.5M4 8.8l4 4 4-4"/></svg></button>` : '';
  drawSpread('');
  choose(Number.isInteger(keep) ? keep : 0);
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
  const all = document.querySelectorAll('.results li > a, #lines .hit');
  document.querySelector('.chosen')?.classList.remove('chosen');
  app.chosen = Math.max(0, Math.min(i, all.length - 1));
  const a = all[app.chosen];
  a?.classList.add('chosen');
  if (i) a?.scrollIntoView({ block: 'nearest' });
  if (!a || a.closest('.results')) peek(a);
}
document.addEventListener('pointermove', e => {
  const a = e.target.closest?.('.peeking .results li > a');
  if (a && !a.classList.contains('chosen') && (e.movementX || e.movementY)) choose([...document.querySelectorAll('.results li > a')].indexOf(a));
});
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
$('theme').onclick = async () => {
  const root = document.documentElement, r = $('theme').getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  await swap(() => { localStorage.look = root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark'; }, 'theme');
  if (root.dataset.motion === 'theme') moving.ready.then(() => root.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${Math.hypot(innerWidth, innerHeight)}px at ${x}px ${y}px)`] }, { duration: 520, easing: 'cubic-bezier(.4, 0, .2, 1)', pseudoElement: '::view-transition-new(root)' })).catch(() => {});
  nameTheme();
};
nameTheme();
const EASE = 'cubic-bezier(.2, .8, .2, 1)';
function toggleSide() {
  const from = $('main').getBoundingClientRect().left;
  const shown = document.documentElement.classList.toggle('side');
  if (innerWidth > 900) localStorage.side = shown ? '1' : '0';
  if (shown && tree.active >= 0) tree.activate(tree.active, true);
  $('toggle').ariaPressed = shown;
  drawSide();
  if (calm.matches) return;
  const by = from - $('main').getBoundingClientRect().left;
  if (by) $('main').animate({ transform: [`translateX(${by}px)`, 'none'] }, { duration: 280, easing: EASE });
  if (shown) $('side').animate({ transform: ['translateX(-28px)', 'none'], opacity: [0, 1] }, { duration: 280, easing: EASE });
}
$('toggle').onclick = toggleSide;
$('shade').onclick = toggleSide;

const KEYS = [
  ['Ir para', [['/', 'Buscar arquivo, símbolo ou texto'], [':', 'Linha deste arquivo'], ['@', 'Função deste arquivo']]],
  ['Lendo um arquivo', [['[ ]', 'Função anterior e próxima'], ['O', 'Trocar entre .cc e .h'], ['Ctrl F', 'Buscar neste arquivo'], ['Y', 'Copiar caminho e linha'], ['Esc', 'Limpar as marcações']]],
  ['Tela', [['Ctrl B', 'Mostrar ou esconder a árvore'], ['?', 'Estes atalhos']]],
];
$('keys').innerHTML = `<h2>Atalhos</h2>${KEYS.map(([title, rows]) => `<h3>${title}</h3><dl>${rows.map(([k, what]) => `<div><dt>${what}</dt><dd>${k.split(' ').map(x => `<kbd>${x}</kbd>`).join('')}</dd></div>`).join('')}</dl>`).join('')}`;
$('keys').addEventListener('click', e => { if (e.target === $('keys')) $('keys').close(); });
$('tree-order').innerHTML = orderSwitch();
$('help').onclick = () => $('keys').showModal();

addEventListener('keydown', e => {
  const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase(), typing = /INPUT/.test(e.target.tagName);
  const act = fn => { e.preventDefault(); fn(); };
  if (mod && (key === 'p' || key === 'k') || key === '/' && !mod && !typing) return act(() => { hideCard(); document.documentElement.classList.add('side'); $('q').select(); $('q').focus(); });
  if ($('keys').open) return;
  if (key === '?' && !mod && !typing) return act(() => $('keys').showModal());
  if (key === 'y' && !mod && !e.altKey && !typing && view.file) return act(copyPlace);
  if (mod && key === 'g') return act(() => ask(':'));
  if ((key === ':' || key === '@') && !mod && !typing) return act(() => ask(key));
  if ((key === '[' || key === ']') && !mod && !typing && view.file) return act(() => stepFunction(key === ']' ? 1 : -1));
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
  if (view.file) { drawHeader(view.file); followOutline(); revealInTree(view.file.path); } else app.at ? revealInTree(app.at) : drawTree();
  setTimeout(() => document.documentElement.classList.add('lively'), 300);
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
