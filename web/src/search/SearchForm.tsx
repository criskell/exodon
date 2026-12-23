import type { Params } from '../types.ts';
import { $ } from '../ui/dom.ts';
import type { Child } from '../ui/jsx-runtime.ts';
import { chosenOnly, showOnly } from './filters.ts';

export interface Asked extends Params {
  q: string;
  path?: string;
  re?: boolean;
  case?: boolean;
  tests?: boolean;
  only?: string;
  within?: string;
}

const ONLY: [value: string, label: string][] = [
  ['', 'Tudo'],
  ['calls', 'Chamadas'],
  ['defs', 'Definições'],
  ['code', 'Código'],
  ['comments', 'Comentários'],
];
const SYNTAX: [key: string, sample: string, what: string][] = [
  ['file', 'file:regex', 'Só em arquivos cujo caminho bate com a regex'],
  ['-file', '-file:regex', 'Fora dos arquivos cujo caminho bate com a regex'],
  ['lang', 'lang:cpp', 'Só numa linguagem: cpp, torque, js, python ou gn'],
  ['case', 'case:yes', 'Diferenciar maiúsculas'],
  ['quote', '"trecho exato"', 'Procura o trecho entre aspas, com espaços'],
  ['only', 'calls:Nome', 'Só chamadas; também defs:, code: e comments:'],
  ['in', 'in:Função', 'Só dentro de funções ou classes com esse nome'],
];
export const searchParams = (): Asked => ({
  q: $('q').value,
  path: $('s-path')?.value,
  re: $('s-re')?.checked,
  case: $('s-case')?.checked,
  tests: $('s-tests')?.checked,
  only: chosenOnly(),
  within: $('s-within')?.value,
});

const Option = ({ id, children }: { id: string; children: Child }) => (
  <label class="option">
    <input type="checkbox" id={id} /> {children}
  </label>
);

export const SearchPage = ({ onChange }: { onChange: () => void }) => (
  <>
    <h1 id="asked" />
    <div id="found" />
    <form id="options" onInput={onChange} onSubmit={e => e.preventDefault()}>
      <h2 id="status" role="status" />
      <div class="order" id="s-only" role="group" aria-label="Mostrar só">
        {ONLY.map(([value, label]) => (
          <button
            type="button"
            data-only={value}
            aria-pressed={!value}
            onClick={() => {
              showOnly(value);
              onChange();
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <Option id="s-re">Regex</Option>
      <Option id="s-case">Diferenciar maiúsculas</Option>
      <Option id="s-tests">Incluir testes</Option>
      <input id="s-path" placeholder="Só em caminhos com…" aria-label="Só em caminhos com" autocomplete="off" spellcheck="false" />
      <input id="s-within" placeholder="Dentro de função…" aria-label="Só dentro de funções ou classes com" autocomplete="off" spellcheck="false" />
      <p class="s-syntax" id="s-syntax">
        {SYNTAX.map(([key, sample, what]) => (
          <span data-key={key} title={what}>
            <code>{sample}</code>
          </span>
        ))}
      </p>
    </form>
    <p id="spread" />
    <div id="lines" />
  </>
);
