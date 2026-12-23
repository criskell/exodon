import { ask } from './ask.ts';
import { Choices, fileChoice } from './choices.tsx';

const TIPS = (sample: string): [text: string, what: string, key?: string][] => [
  [`${sample}:120`, 'abre o arquivo na linha'],
  [`${sample}:120-140`, 'marca um trecho'],
  [`${sample}@`, 'funções e classes do arquivo'],
  [':', 'linha no último arquivo', ':'],
  ['@', 'função no último arquivo', '@'],
  ['v8/src/heap/', 'abre uma pasta'],
];

export const Start = ({ list, sample }: { list: string[]; sample: string }) => (
  <>
    {list.length > 0 && (
      <div>
        <h2>Abertos há pouco</h2>
        <Choices items={list.map(path => fileChoice(0)({ path }))} />
      </div>
    )}
    <div>
      <h2>Vá direto</h2>
      <ul class="tips">
        {TIPS(sample).map(([text, what, key]) => (
          <li>
            <button type="button" data-try={text} onClick={() => ask(text)}>
              <b>{text}</b>
              <span>{what}</span>
              {key && <kbd>{key}</kbd>}
            </button>
          </li>
        ))}
      </ul>
      <p>
        Também dá para colar um link do GitHub ou uma linha de erro do compilador. Lendo um arquivo, <kbd>[</kbd> e <kbd>]</kbd> pulam entre funções.
      </p>
    </div>
  </>
);
