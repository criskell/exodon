import { type ProjectName, underKeys, projectOf, under } from '../project.ts';
import { LINUX_FAMILIES, LINUX_JOURNEYS, LINUX_KNOWN_AS, LINUX_RAIL, LINUX_SECTIONS, LINUX_STAGES, LINUX_TIERS } from './linux.ts';

const V8_STAGES: [name: string, what: string, files: string[]][] = [
  ['Parsing', 'Do texto à AST e aos escopos', ['src/parsing/scanner.h', 'src/parsing/preparser.h', 'src/parsing/parser-base.h', 'src/parsing/parser.cc', 'src/ast/ast.h', 'src/ast/scopes.cc']],
  [
    'Ignition',
    'Gera e interpreta bytecode',
    ['src/interpreter/bytecodes.h', 'src/interpreter/bytecode-generator.cc', 'src/interpreter/bytecode-array-builder.cc', 'src/interpreter/interpreter-generator.cc'],
  ],
  [
    'Sparkplug',
    'Código nativo direto do bytecode',
    ['src/baseline/baseline-compiler.cc', 'src/baseline/baseline-batch-compiler.cc', 'src/baseline/baseline.cc', 'src/baseline/bytecode-offset-iterator.cc'],
  ],
  [
    'Maglev',
    'SSA rápido, guiado por feedback',
    [
      'src/maglev/maglev-graph-builder.cc',
      'src/maglev/maglev-ir.h',
      'src/maglev/maglev-ir.cc',
      'src/maglev/maglev-compiler.cc',
      'src/maglev/maglev-regalloc.cc',
      'src/maglev/maglev-code-generator.cc',
    ],
  ],
  [
    'TurboFan',
    'Otimização pesada, com Turboshaft',
    [
      'src/compiler/pipeline.cc',
      'src/compiler/js-call-reducer.cc',
      'src/compiler/js-native-context-specialization.cc',
      'src/compiler/turboshaft/operations.h',
      'src/compiler/turboshaft/assembler.h',
      'src/compiler/turboshaft/turbolev-graph-builder.cc',
    ],
  ],
  ['Objetos', 'Maps, propriedades e elementos', ['src/objects/map.h', 'src/objects/js-objects.h', 'src/objects/js-function.h', 'src/objects/shared-function-info.h', 'src/objects/elements.cc']],
  ['Feedback e ICs', 'O que o código aprende rodando', ['src/objects/feedback-vector.h', 'src/ic/ic.cc', 'src/ic/accessor-assembler.cc', 'src/execution/tiering-manager.cc']],
  [
    'Builtins',
    'Torque, CSA e runtime em C++',
    ['src/builtins/base.tq', 'src/builtins/builtins-definitions.h', 'src/builtins/array-map.tq', 'src/codegen/code-stub-assembler.cc', 'src/runtime/runtime.h'],
  ],
  ['Heap', 'Alocação e coleta de lixo', ['src/heap/heap.cc', 'src/heap/scavenger.cc', 'src/heap/mark-compact.cc', 'src/heap/concurrent-marking.cc']],
  ['Deoptimizer', 'A volta para o bytecode', ['src/deoptimizer/deoptimizer.cc', 'src/deoptimizer/translated-state.cc', 'src/deoptimizer/deoptimize-reason.h']],
];
const V8_FAMILIES: [name: string, test: RegExp][] = [
  ['Saltos e controle', /^(Jump|Switch|Return|Throw|ReThrow|Suspend|Resume|Abort|ForIn|ForOf|SetPendingMessage|GetIterator)/],
  ['Chamadas', /^(Call|Construct|Invoke|TailCall|FindNonDefault|GetSuper)/],
  ['Criação', /^(Create|Clone|GetTemplate|PushContext|PopContext)/],
  ['Propriedades', /Property|Keyed|Named|Global|Lookup|InArrayLiteral|Element/],
  ['Carregar e guardar', /^(Lda|Sta|Ldar|Star|Mov|LdaModule|StaModule)/],
  ['Testes e conversões', /^(Test|To[A-Z]|TypeOf|LogicalNot)/],
  ['Aritmética e bits', /^(Add|Sub|Mul|Div|Mod|Exp|Bitwise|Shift|Inc|Dec|Negate)/],
  ['Outros', /./],
];

const V8_KNOWN_AS: Record<string, string> = {
  'src/interpreter': 'Ignition',
  'src/baseline': 'Sparkplug',
  'src/compiler': 'TurboFan',
  'src/ic': 'inline caches',
  'src/heap': 'coleta de lixo',
  out: 'arquivos gerados no build',
};
const V8_JOURNEYS: [code: string, bytecode: string][] = [
  ['pessoa.nome', 'GetNamedProperty'],
  ['lista[i]', 'GetKeyedProperty'],
  ['a + b', 'Add'],
  ['a === b', 'TestEqualStrict'],
  ['fn(x)', 'CallUndefinedReceiver1'],
  ['{ x: 1 }', 'CreateObjectLiteral'],
];
const V8_TIERS: Record<string, string> = {
  Declaração: 'O bytecode e os operandos que ele recebe.',
  Emissão: 'Onde a árvore de sintaxe vira este bytecode.',
  Ignition: 'O interpretador, a primeira vez que o código roda.',
  Sparkplug: 'Traduz o bytecode direto para código de máquina, sem otimizar.',
  Maglev: 'Otimiza rápido, usando os tipos já observados.',
  TurboFan: 'Otimiza a fundo o código mais quente.',
};

const V8_SECTIONS: [title: string, dirs: string[]][] = [
  ['Compilação', ['parsing', 'ast', 'interpreter', 'baseline', 'maglev', 'compiler', 'compiler/turboshaft', 'codegen', 'compiler-dispatcher', 'deoptimizer']],
  ['Execução e memória', ['execution', 'objects', 'ic', 'builtins', 'runtime', 'heap', 'handles', 'roots', 'snapshot']],
  ['Recursos da linguagem', ['regexp', 'strings', 'numbers', 'bigint', 'date', 'json', 'wasm', 'torque']],
];

const V8_RAIL: [icon: string, label: string, dir: string][] = [
  ['scan', 'Parsing', 'src/parsing'],
  ['flame', 'Ignition', 'src/interpreter'],
  ['plug', 'Sparkplug', 'src/baseline'],
  ['train', 'Maglev', 'src/maglev'],
  ['fan', 'TurboFan', 'src/compiler'],
  ['shaft', 'Turboshaft', 'src/compiler/turboshaft'],
  ['back', 'Deoptimizer', 'src/deoptimizer'],
  ['cube', 'Objetos', 'src/objects'],
  ['slots', 'Inline caches', 'src/ic'],
  ['nut', 'Builtins', 'src/builtins'],
  ['heap', 'Heap', 'src/heap'],
];

const stages = (name: ProjectName, list: [string, string, string[]][]): [string, string, string[]][] => list.map(([a, b, files]) => [a, b, files.map(f => under(name, f))]);
const rail = (name: ProjectName, list: [string, string, string][]): [string, string, string][] => list.map(([a, b, dir]) => [a, b, under(name, dir)]);

export const STAGES_OF: Record<ProjectName, [name: string, what: string, files: string[]][]> = { v8: stages('v8', V8_STAGES), linux: stages('linux', LINUX_STAGES) };
export const STAGES = [...STAGES_OF.v8, ...STAGES_OF.linux];
export const FAMILIES_OF: Record<ProjectName, [name: string, test: RegExp][]> = { v8: V8_FAMILIES, linux: LINUX_FAMILIES };
export const KNOWN_AS: Record<string, string> = { ...underKeys('v8', V8_KNOWN_AS), ...underKeys('linux', LINUX_KNOWN_AS), v8: 'o motor de JavaScript', linux: 'o kernel' };
export type Journey = [code: string, name: string, project: ProjectName];
const journeys = (project: ProjectName, list: [string, string][]): Journey[] => list.map(([code, name]) => [code, name, project]);
export const JOURNEYS: Journey[] = [...journeys('v8', V8_JOURNEYS), ...journeys('linux', LINUX_JOURNEYS)];
export const TIERS_OF: Record<ProjectName, Record<string, string>> = { v8: V8_TIERS, linux: LINUX_TIERS };
export const tiersFor = (path: string) => TIERS_OF[projectOf(path).name];
export const SECTIONS = [...V8_SECTIONS, ...LINUX_SECTIONS];
export const RAIL_OF: Record<ProjectName, [icon: string, label: string, dir: string][]> = { v8: rail('v8', V8_RAIL), linux: rail('linux', LINUX_RAIL) };
