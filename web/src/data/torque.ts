import type { Lesson } from './cpp.ts';

const DOCS = 'https://v8.dev/docs/torque';

const lesson = (title: string, text: string, ref = DOCS): Lesson => ({ title, text, ref });

const LABELS = lesson(
  'labels, goto, otherwise',
  'Saídas alternativas de uma macro. A macro declara labels NotSmi e, lá dentro, goto NotSmi sai por esse caminho. Quem chama diz para onde ir com otherwise, como em Cast<Smi>(x) otherwise Bailout. É assim que o Torque trata o caso que falhou, como um cast que não deu certo, sem exceções e sem custo no caminho rápido.',
);

const TRY = lesson(
  'try e label',
  'try { ... } label Falhou { ... } cria um label local: qualquer goto Falhou, ou otherwise Falhou, dentro do try pula para o bloco do label. Não tem nada a ver com exceções do JavaScript; é só um alvo de salto. O label pode receber valores, como label Falhou(motivo: Smi).',
);

const BITFIELD = lesson(
  'bitfield struct',
  'Descreve campos empacotados nos bits de um inteiro: bitfield struct Flags extends uint32 { is_strict: bool: 1 bit; kind: FunctionKind: 5 bit; }. Cada campo vira uma classe BitField do C++ (src/base/bit-field.h) com encode, decode e update, e no Torque é lido como um campo comum.',
);

const IMPLICIT = lesson(
  'implicit',
  'Parâmetros implicit, num parêntese antes dos normais, são passados sozinhos: quem chama não os escreve, e o Torque pega do escopo de quem chama uma variável com o mesmo nome. Quase sempre é o context, que assim não precisa aparecer em cada chamada.',
);

const IF = lesson(
  '@if e @ifnot',
  'Liga ou desliga uma declaração, um campo ou um trecho conforme uma flag de build, como @if(V8_ENABLE_WEBASSEMBLY). É o #ifdef do Torque: o que está desligado não existe no código gerado daquele build.',
);

export const TORQUE: Record<string, Lesson> = {
  macro: lesson(
    'macro',
    'Um trecho de código que é copiado para dentro de quem o chama, como uma função inline do C++. No código gerado vira uma função C++ com sufixo de tipos, como UnsafeCast_Symbol_0, que constrói o grafo do CodeStubAssembler. Não existe sozinha no binário; por isso pode receber e devolver structs, constexpr e labels.',
  ),
  builtin: lesson(
    'builtin',
    'Uma função compilada uma vez para código de máquina, com entrada própria na tabela de builtins do isolate. Ao contrário de uma macro, não é copiada: quem chama faz uma chamada de verdade. Gera um TF_BUILTIN no C++. Os parâmetros e o retorno precisam caber em registradores, ou seja, valores tagged ou inteiros simples.',
    'https://v8.dev/docs/torque-builtins',
  ),
  javascript: lesson(
    'javascript builtin',
    'Um builtin que segue a convenção de chamada do JavaScript, e por isso pode ser instalado como uma função JS, como Array.prototype.at. Recebe os argumentos JS e, pelo js-implicit, o context, o receiver (o this), o target e o newTarget.',
    'https://v8.dev/docs/torque-builtins',
  ),
  transitioning: lesson(
    'transitioning',
    'Avisa que a macro ou o builtin pode rodar JavaScript qualquer (getters, proxies, valueOf) ou mudar o map de objetos. O Torque não deixa chamar algo transitioning de dentro de algo que não seja, então quem lê sabe exatamente onde as suposições sobre os objetos podem deixar de valer.',
  ),
  implicit: IMPLICIT,
  'js-implicit': lesson(
    'js-implicit',
    'Os parâmetros que a convenção do JavaScript passa por fora da lista de argumentos: context, receiver (o this), target (a própria função) e newTarget. Um javascript builtin declara só os que usa.',
    'https://v8.dev/docs/torque-builtins',
  ),
  extern: lesson(
    'extern',
    'Declara algo que existe fora do Torque, em C++: uma macro do CodeStubAssembler, uma função do runtime, um builtin escrito em CSA, uma classe ou um enum. O Torque só confia na assinatura; o clique leva à implementação em C++.',
  ),
  runtime: lesson(
    'runtime',
    'Uma função do runtime em C++, escrita com RUNTIME_FUNCTION(Runtime_Nome) em src/runtime/. Chamar é caro: o código sai do builtin gerado e entra em C++. Por isso costuma aparecer no caminho lento.',
  ),
  intrinsic: lesson('intrinsic', 'Uma operação que o próprio compilador do Torque implementa, escrita com %, como %RawDownCast ou %GetClassMapConstant. Não tem corpo em nenhum .tq.'),
  labels: LABELS,
  goto: LABELS,
  otherwise: LABELS,
  label: TRY,
  try: TRY,
  typeswitch: lesson(
    'typeswitch',
    'Um switch pelo tipo do valor em tempo de execução: typeswitch (x) { case (s: Smi): ... case (n: HeapNumber): ... case (Object): ... }. Cada case testa o tipo e já entrega a variável com o tipo mais estreito, sem precisar de cast.',
  ),
  case: lesson('case', 'Um ramo do typeswitch: case (s: Smi) roda quando o valor é um Smi e liga s a ele com esse tipo.'),
  constexpr: lesson(
    'constexpr',
    'Um valor conhecido quando o código é gerado, no build do V8, e não quando ele roda. constexpr int31 é um inteiro do C++ que vira constante no código de máquina. if constexpr escolhe o ramo na geração: o outro nem chega ao binário.',
  ),
  type: lesson(
    'type',
    "Declara um tipo do Torque, como type Smi extends StrongTagged generates 'TNode<Smi>' constexpr 'Smi'. extends diz o supertipo, generates diz o tipo C++ usado no código gerado e constexpr o tipo C++ dos valores conhecidos na geração. Um tipo pode ser a união de outros, como Smi | HeapNumber.",
  ),
  generates: lesson('generates', "Liga um tipo do Torque ao tipo C++ que o representa no código gerado, como 'TNode<Smi>'."),
  extends: lesson('extends', 'O supertipo de um tipo ou de uma classe. Um valor do subtipo pode ser usado onde se espera o supertipo; o contrário precisa de Cast.'),
  class: lesson(
    'class',
    'Descreve o layout de um objeto do heap do V8: os campos, os tipos e a ordem. O Torque gera a classe C++ TorqueGeneratedNome, com offsets, getters, setters, verificação e impressão, e a classe C++ escrita à mão herda dela. extern class diz que também existe uma classe C++ com esse nome.',
  ),
  shape: lesson(
    'shape',
    'Um layout de JSObject com campos dentro do próprio objeto, sem ser uma classe nova: não tem instance type nem map próprio. Serve para objetos como o de argumentos, que são JSObjects com um formato conhecido.',
  ),
  struct: lesson(
    'struct',
    'Um grupo de valores que não vive no heap: existe só em variáveis e registradores do código gerado. Serve para devolver vários valores de uma macro, como IteratorRecord. No C++ gerado vira TorqueStructNome.',
  ),
  weak: lesson('weak', 'Um campo ou tipo que pode guardar uma referência fraca: o coletor de lixo pode limpar o objeto apontado, e o campo vira cleared.'),
  transient: lesson(
    'transient',
    'Um tipo cuja garantia vale só até rodar algo transitioning. FastJSArray é transient: depois de chamar JavaScript qualquer, o array pode ter deixado de ser rápido, e o Torque não deixa mais usar a variável com esse tipo.',
  ),
  deferred: lesson('deferred', 'Marca um bloco como caminho raro. O código gerado o coloca longe do caminho rápido, o que ajuda o cache de instruções.'),
  tail: lesson('tail', 'Chamada de cauda: tail Foo(...) termina o builtin atual e passa a vez para Foo, que devolve direto para quem chamou. Não ocupa outro quadro na pilha.'),
  let: lesson('let', 'Declara uma variável que pode ser reatribuída. Toda variável tem tipo, escrito ou deduzido do valor.'),
  const: lesson('const', 'Numa variável, não pode ser reatribuída. Num campo de classe, o campo não muda depois que o objeto é criado, e o Torque não gera setter para ele.'),
  namespace: lesson('namespace', 'Agrupa declarações, como no C++. No código gerado, os nomes ganham o namespace como prefixo.'),
  enum: lesson('enum', 'extern enum liga a um enum do C++, como ElementsKind, e deixa usar os valores no Torque. Um enum declarado só no Torque também gera o enum em C++.'),
  bitfield: BITFIELD,
  bit: BITFIELD,
  bits: BITFIELD,
  operator: lesson('operator', "Diz qual macro roda quando se usa um operador: extern operator '+' macro SmiAdd(Smi, Smi): Smi. Também existe operator '.campo' para acesso customizado a um campo."),
  unreachable: lesson('unreachable', 'Diz que o ponto não pode ser alcançado. Se for, o processo cai com um erro fatal.'),
  never: lesson('never', 'O tipo de quem nunca volta normalmente: uma macro que sempre sai por goto, lança erro ou cai.'),
  dcheck: lesson('dcheck', 'Verifica a condição só em builds de debug; no release some. Para a verificação que vale sempre, use check.'),
  check: lesson('check', 'Verifica a condição em todo build e derruba o processo se ela for falsa.'),
  static_assert: lesson('static_assert', 'Verifica a condição na geração do código, com valores constexpr. Se falhar, o build do V8 para.'),
  debug: lesson('debug', 'Em builds de debug, para o programa como um breakpoint quando chega aqui.'),
  '@export': lesson('@export', 'Torna a macro chamável do C++: o código gerado ganha uma função em exported-macros-assembler.h, que o código CSA escrito à mão pode usar.'),
  '@abstract': lesson('@abstract', 'Uma classe que nunca é criada diretamente, só as que herdam dela.'),
  '@if': IF,
  '@ifnot': IF,
};
