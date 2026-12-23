import type { ProjectName } from '../project.ts';

interface Copy {
  home: string;
  index: string;
  subject: string;
  usual: (name: string) => boolean;
  artWords: string;
}

export const COPY: Record<ProjectName, Copy> = {
  v8: {
    home: 'Uma expressão de JavaScript passa pelo parser, pelo Ignition e pelos compiladores do V8. Escolha uma e leia o trecho real de cada etapa.',
    index: 'As instruções que o Ignition executa. Cada uma leva à implementação dela em todos os compiladores.',
    subject: 'O bytecode aqui é ',
    usual: name => !/^(Star\d|DebugBreak|Wide|ExtraWide|Illegal)/.test(name),
    artWords: 'Ldar Star Add Return ',
  },
  linux: {
    home: 'Uma chamada de sistema sai do programa, passa pela tabela do x86 e atravessa as camadas do kernel. Escolha uma e leia o trecho real de cada etapa.',
    index: 'As chamadas de sistema que o kernel oferece. Cada uma leva do número na tabela até a função que faz o trabalho.',
    subject: 'A syscall aqui é ',
    usual: name => /^sys_[a-z]/.test(name) && !/^sys_(32|64)_/.test(name),
    artWords: 'read write openat mmap clone ',
  },
};
