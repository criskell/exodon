export interface Lesson {
  title: string;
  text: string;
  ref: string;
}

const CPP = 'https://en.cppreference.com/w/cpp/';

const lesson = (title: string, ref: string, text: string): Lesson => ({ title, text, ref: CPP + ref });

const CONDITIONAL = lesson(
  '#if, #ifdef, #ifndef, #else, #endif',
  'preprocessor/conditional',
  'Compila ou descarta um trecho conforme uma condição que o pré-processador avalia antes do compilador. #ifdef X e #ifndef X só testam se a macro X existe. O V8 usa isso para separar código por arquitetura, como em #if V8_TARGET_ARCH_X64, e nas guardas de header (#ifndef V8_OBJECTS_MAP_H_), que evitam incluir o mesmo arquivo duas vezes.',
);

const ACCESS = lesson(
  'public, protected, private',
  'language/access',
  'Dizem quem pode usar os membros declarados abaixo: public, qualquer um; protected, a própria classe e as derivadas; private, só a própria classe (e quem ela declarar friend). Na herança, como em class A : public B, dizem como os membros de B aparecem em A.',
);

const CLASS = lesson(
  'class e struct',
  'language/class',
  'As duas definem um tipo com dados e métodos. A única diferença é o acesso padrão: em struct tudo começa public, em class começa private, e o mesmo vale para a herança. Por convenção, struct costuma ser usado para agrupar dados simples.',
);

const ENUM_CLASS = lesson(
  'enum class',
  'language/enum',
  'Enum com escopo: os valores ficam dentro do nome do tipo (Kind::kFoo) e não viram int sozinhos; para converter é preciso static_cast. Também dá para escolher o inteiro por baixo, como em enum class Foo : uint8_t, o que o V8 usa para economizar memória.',
);

const CASTS = 'Os casts com nome deixam claro o tipo de conversão e são fáceis de procurar no código, ao contrário do cast no estilo C, (T)x.';

export const LESSONS: Record<string, Lesson> = {
  namespace: lesson(
    'namespace',
    'language/namespace',
    'Agrupa nomes para que não colidam com os de outras bibliotecas. Quase todo o V8 fica em v8::internal, por isso um Map daqui não briga com std::map. Um namespace sem nome (namespace {) deixa o que está dentro visível só neste arquivo .cc.',
  ),
  template: lesson(
    'template',
    'language/templates',
    'Escreve o código uma vez para vários tipos; o compilador gera uma versão para cada tipo usado, o que se chama instanciação. É assim que Handle<Map> e Handle<String> saem de uma classe só. template<> antes de uma definição é uma especialização: a versão escrita à mão para um tipo específico.',
  ),
  typename: lesson(
    'typename',
    'keyword/typename',
    'Dentro de um template, avisa que um nome que depende do parâmetro é um tipo, como em typename T::value_type; sem isso o compilador assume que é um valor. Em template<typename T> é só outra forma de escrever template<class T>.',
  ),
  constexpr: lesson(
    'constexpr',
    'language/constexpr',
    'Diz que a variável ou a função pode ser calculada em tempo de compilação. Constantes do V8 como kSystemPointerSize são constexpr, então viram números fixos no binário e podem ser usadas em tamanhos de array e em static_assert. Uma função constexpr também pode rodar normalmente, em tempo de execução.',
  ),
  consteval: lesson(
    'consteval',
    'language/consteval',
    'Como constexpr, mas obriga a função a ser avaliada em tempo de compilação. Chamá-la com um valor que só se conhece em execução é erro de compilação.',
  ),
  constinit: lesson(
    'constinit',
    'language/constinit',
    'Garante que uma variável estática é inicializada em tempo de compilação, sem depender da ordem em que os arquivos são inicializados. Ao contrário de constexpr, a variável pode mudar depois.',
  ),
  virtual: lesson(
    'virtual',
    'language/virtual',
    'Faz a chamada do método ser decidida em tempo de execução, pelo tipo real do objeto, através de uma tabela de funções (vtable). Com = 0 no fim, a função é pura e a classe vira abstrata, servindo só de base. Os objetos do heap do JavaScript no V8 não usam virtual: são layouts de memória, e o tipo deles vem do Map.',
  ),
  override: lesson(
    'override',
    'language/override',
    'Marca um método que substitui um virtual da classe base. Se a assinatura não bater com nenhum virtual da base, o compilador dá erro, em vez de criar sem querer um método novo que nunca é chamado.',
  ),
  final: lesson(
    'final',
    'language/final',
    'Numa classe, impede que alguém herde dela; num método virtual, impede que as classes derivadas o substituam. Também ajuda o compilador a trocar a chamada virtual por uma chamada direta.',
  ),
  explicit: lesson(
    'explicit',
    'language/explicit',
    'Impede que um construtor ou operador de conversão seja usado em conversões implícitas. Se Foo(int) é explicit, Foo f = 3; não compila; é preciso escrever Foo f(3). Evita conversões que acontecem sem ninguém perceber.',
  ),
  inline: lesson(
    'inline',
    'language/inline',
    'Hoje significa principalmente que a definição pode aparecer em vários arquivos .cc sem dar erro de definição duplicada; por isso funções definidas em headers são inline. Se a função é expandida no lugar da chamada é o compilador que decide. No V8, os arquivos -inl.h reúnem essas definições.',
  ),
  static: lesson(
    'static',
    'keyword/static',
    'O sentido depende do lugar. Num membro de classe: pertence à classe, não a cada objeto. Numa variável dentro de função: é criada uma vez e dura o programa inteiro. Numa função ou variável fora de classe: só é visível neste arquivo.',
  ),
  const: lesson(
    'const',
    'language/cv',
    'Promete não modificar. Numa variável, o valor não muda. Depois dos parâmetros de um método, como em int size() const, o método não altera o objeto. Num parâmetro const T&, o valor chega por referência, sem cópia e sem poder ser alterado.',
  ),
  mutable: lesson(
    'mutable',
    'language/cv',
    'Deixa um campo ser alterado mesmo dentro de um método const. Serve para coisas que não mudam o valor lógico do objeto, como um cache ou um mutex. Numa lambda, [x]() mutable permite alterar a cópia capturada de x.',
  ),
  auto: lesson(
    'auto',
    'language/auto',
    'O compilador deduz o tipo pela expressão à direita, como em auto it = map.find(key). O tipo continua fixo em tempo de compilação; só não precisa ser escrito. Como tipo de retorno, deixa a função deduzir o que devolve.',
  ),
  decltype: lesson(
    'decltype',
    'language/decltype',
    'Dá o tipo de uma expressão sem avaliá-la. decltype(x) é o tipo com que x foi declarado; é útil em templates para repetir um tipo difícil de escrever.',
  ),
  using: lesson(
    'using',
    'keyword/using',
    'Tem alguns usos. using Alias = Tipo; cria um apelido de tipo, como typedef, só que mais legível. using std::swap; traz um nome para o escopo atual, e using namespace X; traz todos os nomes de X. Dentro de uma classe, using Base::Base; herda os construtores da base.',
  ),
  typedef: lesson('typedef', 'language/typedef', 'Cria um apelido para um tipo, como em typedef int Foo;. É a forma antiga de using Foo = int;.'),
  friend: lesson('friend', 'language/friend', 'Dá a outra classe ou função acesso aos membros private e protected desta classe. A amizade não é herdada e não vale nos dois sentidos.'),
  operator: lesson(
    'operator',
    'language/operators',
    'Define o que um operador faz com o seu tipo, como operator== ou operator[]. Também aparece em conversões: operator bool() deixa o objeto ser usado direto num if.',
  ),
  nullptr: lesson(
    'nullptr',
    'language/nullptr',
    'O ponteiro nulo, com um tipo próprio (std::nullptr_t). Substitui NULL e 0, que são inteiros e podem fazer o compilador escolher a sobrecarga errada de uma função.',
  ),
  noexcept: lesson(
    'noexcept',
    'language/noexcept_spec',
    'Promete que a função não lança exceção; se lançar, o programa termina. O V8 é compilado sem exceções de C++, então ali o noexcept serve mais para documentar e para que contêineres como std::vector movam os elementos em vez de copiá-los.',
  ),
  enum: lesson(
    'enum',
    'language/enum',
    'Um tipo com uma lista de valores com nome. No enum simples, sem class, os valores ficam visíveis no escopo de fora e viram int sozinhos; enum class evita as duas coisas.',
  ),
  'enum class': ENUM_CLASS,
  class: CLASS,
  struct: CLASS,
  public: ACCESS,
  protected: ACCESS,
  private: ACCESS,
  this: lesson('this', 'language/this', 'Ponteiro para o objeto em que o método foi chamado. this->x é o mesmo que x, a não ser que um parâmetro ou variável local tenha o mesmo nome.'),
  new: lesson(
    'new',
    'language/new',
    'Aloca memória e chama o construtor; o que é criado com new precisa de um delete depois. Objetos do JavaScript não são criados assim no V8: eles vivem no heap do próprio V8 e são criados pela Factory, como em factory->NewJSObject(...).',
  ),
  delete: lesson(
    'delete',
    'language/delete',
    'Destrói um objeto criado com new e libera a memória. Depois de uma declaração, como em Foo(const Foo&) = delete;, proíbe aquela função; é o jeito comum de impedir cópias.',
  ),
  default: lesson(
    'default',
    'keyword/default',
    'Num switch, é o caso que roda quando nenhum outro bate. Depois de uma declaração, como em Foo() = default;, pede a versão que o compilador gera sozinho.',
  ),
  sizeof: lesson('sizeof', 'language/sizeof', 'Tamanho em bytes de um tipo ou de um objeto, calculado em tempo de compilação.'),
  static_assert: lesson(
    'static_assert',
    'language/static_assert',
    'Checagem em tempo de compilação: se a condição for falsa, o build falha com a mensagem dada. O V8 usa para garantir tamanhos e alinhamentos dos seus layouts de memória.',
  ),
  static_cast: lesson(
    'static_cast',
    'language/static_cast',
    `Conversão checada em tempo de compilação entre tipos relacionados: números, enum para inteiro, ponteiro da base para a derivada (este último sem verificação em execução). ${CASTS}`,
  ),
  reinterpret_cast: lesson(
    'reinterpret_cast',
    'language/reinterpret_cast',
    `Trata os mesmos bits como outro tipo, por exemplo um endereço inteiro como ponteiro. Não converte nada: quem escreve garante que faz sentido. ${CASTS}`,
  ),
  const_cast: lesson('const_cast', 'language/const_cast', `Tira ou põe const num ponteiro ou referência. Modificar algo que foi criado como const continua sendo comportamento indefinido. ${CASTS}`),
  dynamic_cast: lesson(
    'dynamic_cast',
    'language/dynamic_cast',
    'Converte entre classes com métodos virtuais checando o tipo em execução; com ponteiro, devolve nullptr se o objeto não for daquele tipo. O V8 é compilado sem essa informação de tipo (RTTI), então usa as próprias checagens, como IsMap(x) e Cast<Map>(x).',
  ),
  union: lesson('union', 'language/union', 'Vários campos que dividem a mesma memória; só um deles vale por vez, e o tamanho é o do maior.'),
  volatile: lesson(
    'volatile',
    'language/cv',
    'Diz que a variável pode mudar por fora do programa, como um registrador de hardware, então o compilador não pode eliminar leituras e escritas. Não serve para sincronizar threads; para isso existe std::atomic.',
  ),
  thread_local: lesson('thread_local', 'language/storage_duration', 'Cada thread tem a sua própria cópia da variável.'),
  extern: lesson(
    'extern',
    'language/storage_duration',
    'Declara algo que está definido em outro arquivo. extern "C" desliga a decoração de nomes do C++, para que a função possa ser chamada a partir de C ou de assembly.',
  ),
  concept: lesson(
    'concept',
    'language/constraints',
    'Dá nome a um requisito para parâmetros de template, como std::integral (C++20). Se o tipo não cumprir, o erro aparece no ponto da chamada, e não no meio do template.',
  ),
  requires: lesson(
    'requires',
    'language/constraints',
    'Lista as condições que os parâmetros de um template precisam cumprir (C++20). Se não cumprirem, aquela versão nem é considerada, e o erro fica mais claro.',
  ),
  alignas: lesson('alignas', 'language/alignas', 'Pede que uma variável ou tipo fique em um endereço múltiplo de um certo número de bytes.'),
  alignof: lesson('alignof', 'language/alignof', 'Diz o alinhamento em bytes que um tipo exige.'),
  throw: lesson(
    'throw',
    'language/throw',
    'Lança uma exceção de C++. O V8 é compilado sem exceções de C++, então quase não aparece; as exceções do JavaScript são outra coisa, tratadas pelo próprio V8, como em isolate->Throw(...).',
  ),
  try: lesson('try', 'language/try', 'Começa um bloco cujas exceções de C++ podem ser tratadas por um catch. O V8 é compilado sem exceções de C++; os erros do JavaScript passam por outro mecanismo.'),
  catch: lesson('catch', 'language/try', 'Trata uma exceção de C++ lançada dentro do try. O V8 é compilado sem exceções de C++; os erros do JavaScript passam por outro mecanismo.'),
  '#include': lesson(
    '#include',
    'preprocessor/include',
    'Cola aqui o conteúdo de outro arquivo antes de compilar. Com aspas, o compilador procura primeiro perto do arquivo atual e depois nos diretórios configurados; com <>, só nos diretórios do sistema e da biblioteca padrão. No V8 os caminhos partem da raiz do projeto, como "src/objects/map.h".',
  ),
  '#define': lesson(
    '#define',
    'preprocessor/replace',
    'Cria uma macro: o pré-processador troca o texto antes de o compilador ver o código, sem tipos e sem escopo. O V8 usa muito para gerar listas, as chamadas macros X, como BYTECODE_LIST, e para checagens como DCHECK.',
  ),
  '#undef': lesson('#undef', 'preprocessor/replace', 'Remove uma macro criada antes com #define. É comum depois de uma macro X: define, usa a lista e desfaz.'),
  '#pragma': lesson('#pragma', 'preprocessor/impl', 'Instrução específica do compilador; o que ele não reconhece é ignorado. #pragma once impede que o mesmo header seja incluído duas vezes.'),
  '#if': CONDITIONAL,
  '#ifdef': CONDITIONAL,
  '#ifndef': CONDITIONAL,
  '#elif': CONDITIONAL,
  '#else': CONDITIONAL,
  '#endif': CONDITIONAL,
  'std::move': lesson(
    'std::move',
    'utility/move',
    'Não move nada sozinho: só converte o valor para uma referência rvalue (T&&), sinalizando que ele pode ser esvaziado. Quem move de fato é o construtor ou a atribuição de movimento do tipo. Depois de std::move(x), x continua válido, mas com um valor que não se deve usar.',
  ),
  'std::forward': lesson(
    'std::forward',
    'utility/forward',
    'Repassa um argumento para outra função mantendo o que ele era: se chegou como temporário, continua temporário. Usado junto com T&& em templates.',
  ),
  '&&': lesson(
    '&&',
    'language/reference',
    'Depende do lugar. Num tipo, como em Foo(Foo&& other), é uma referência rvalue: aceita temporários e permite mover. Num template com T deduzido, T&& aceita qualquer coisa e é chamado de referência de encaminhamento. Numa expressão, a && b é o E lógico, que só avalia b se a for verdadeiro.',
  ),
  '::': lesson(
    '::',
    'language/qualified_lookup',
    'Operador de escopo: Classe::membro ou namespace::nome. Na definição Map::Foo() { ... }, diz que Foo pertence à classe Map. Começando com ::, como em ::foo, procura o nome no escopo global.',
  ),
  '->': lesson(
    '->',
    'language/operator_member_access',
    'Acessa um membro através de um ponteiro: p->x é o mesmo que (*p).x. Tipos do V8 como Handle definem operator-> para se comportarem como ponteiros. Depois dos parâmetros, como em auto f() -> int, indica o tipo de retorno.',
  ),
  lambda: lesson(
    'lambda',
    'language/lambda',
    'Uma função sem nome escrita no lugar. Os colchetes dizem o que ela pega de fora: [&] tudo por referência, [=] tudo por cópia, [this] o objeto atual, [x, &y] só x por cópia e y por referência. Cuidado ao guardar uma lambda com [&] para depois: as referências podem apontar para variáveis que já deixaram de existir.',
  ),
};

const outside = (title: string, ref: string, text: string): Lesson => ({ title, text, ref });

const BUILTIN = outside(
  '__builtin_*',
  'https://gcc.gnu.org/onlinedocs/gcc/Other-Builtins.html',
  'Funções embutidas no GCC e no Clang: o compilador as conhece e gera o código direto, sem chamar nada. __builtin_expect avisa qual resultado de uma condição é o mais provável, e é isso que está por trás do V8_LIKELY e do V8_UNLIKELY do V8. Outras comuns: __builtin_popcount, __builtin_unreachable e __builtin_offsetof.',
);

const HAS = outside(
  '__has_builtin, __has_attribute, __has_feature, __has_include',
  'https://clang.llvm.org/docs/LanguageExtensions.html#feature-checking-macros',
  'Perguntas que o código faz ao compilador dentro de um #if: este builtin, atributo, recurso ou header existe? Assim o mesmo código compila em compiladores diferentes. O v8config.h usa __has_attribute(always_inline) e __has_include("v8-gn.h"). __has_include é padrão desde o C++17; os outros são extensões do Clang que o GCC também aceita.',
);

const WHERE = lesson(
  '__FILE__, __LINE__, __func__',
  'preprocessor/replace',
  '__FILE__ e __LINE__ são macros que viram o nome do arquivo e o número da linha onde aparecem; __func__ é o nome da função atual. Servem para mensagens de erro que dizem onde algo aconteceu: o V8_LOG_ARGS do logging.h passa __FILE__ e __LINE__ para as mensagens de CHECK.',
);

const WHICH = outside(
  '__clang__, __GNUC__, _MSC_VER',
  'https://gcc.gnu.org/onlinedocs/cpp/Common-Predefined-Macros.html',
  'Macros que cada compilador define sozinho para se identificar: __clang__ no Clang, __GNUC__ no GCC (e também no Clang, que imita o GCC) e _MSC_VER no compilador da Microsoft. O v8config.h testa defined(__clang__) para decidir quais recursos usar.',
);

const COMPILER: Record<string, Lesson> = {
  __attribute__: outside(
    '__attribute__',
    'https://gcc.gnu.org/onlinedocs/gcc/Attribute-Syntax.html',
    'Extensão do GCC e do Clang para dar instruções extras ao compilador sobre uma função, variável ou tipo, como unused (não avisar se não for usado), always_inline (sempre expandir no lugar da chamada) ou visibility (o que fica visível fora da biblioteca). O V8_ALLOW_UNUSED do V8 é __attribute__((unused)). No C++ padrão, a forma equivalente é [[...]].',
  ),
  __declspec: outside(
    '__declspec',
    'https://learn.microsoft.com/cpp/cpp/declspec',
    'A versão do compilador da Microsoft para atributos como os do __attribute__. No V8 aparece no V8_EXPORT: __declspec(dllexport) marca o que a DLL do V8 exporta quando é compilada no Windows.',
  ),
  __VA_ARGS__: lesson(
    '__VA_ARGS__',
    'preprocessor/replace',
    'Dentro de uma macro declarada com ..., vira todos os argumentos que sobraram, separados por vírgula. É assim que macros como as de log do V8 repassam qualquer número de argumentos: #define V8_LOG_ARGS(...) __FILE__, __LINE__, __VA_ARGS__.',
  ),
  __FILE__: WHERE,
  __LINE__: WHERE,
  __func__: WHERE,
  __clang__: WHICH,
  __GNUC__: WHICH,
  _MSC_VER: WHICH,
  _Pragma: lesson(
    '_Pragma',
    'preprocessor/impl',
    'A forma de #pragma que pode ser usada dentro de uma macro, já que uma macro não pode conter uma linha com #. O V8 usa, por exemplo, _Pragma("GCC diagnostic push") em macros do src/base/macros.h para desligar um aviso só num trecho.',
  ),
};

export function lessonFor(word: string): Lesson | undefined {
  if (word.startsWith('__builtin_')) return BUILTIN;
  if (word.startsWith('__has_')) return HAS;
  return COMPILER[word];
}

export const isCompilerName = (word: string) => lessonFor(word) !== undefined;
