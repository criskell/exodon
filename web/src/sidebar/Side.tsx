import { head, marked, repo } from '../state.ts';
import { $ } from '../ui/dom.ts';
import { symbolURL } from '../ui/format.ts';
import { mount } from '../ui/jsx-runtime.ts';
import { OrderSwitch } from '../ui/order.tsx';

const Tracked = () => (
  <p id="tracked" hidden={() => !marked.value.steps.length}>
    {() => <a href={symbolURL(marked.value.name)}>{marked.value.name}</a>}
  </p>
);

export const Side = () => (
  <>
    <form id="top" role="search" onSubmit={e => e.preventDefault()}>
      <svg aria-hidden="true" viewBox="0 0 16 16">
        <circle cx="7" cy="7" r="4.3" />
        <path d="m10.3 10.3 3.5 3.5" />
      </svg>
      <input id="q" placeholder="Arquivo:linha, símbolo ou texto" aria-label="Buscar arquivo, linha, símbolo ou texto" autocomplete="off" spellcheck="false" />
      <kbd>/</kbd>
    </form>
    <div id="tree" aria-label="Arquivos do V8 e do Linux" />
    <div id="foot">
      <Tracked />
      <span id="head">
        {() =>
          head.value &&
          Object.entries(repo.heads)
            .map(([name, h]) => `${name} @ ${h.slice(0, 7)}`)
            .join(' · ')
        }
      </span>
      <div id="tree-order">
        <OrderSwitch />
      </div>
      <button type="button" id="help" title="Atalhos (?)" aria-label="Atalhos do teclado" onClick={() => $('keys').showModal()}>
        <kbd>?</kbd>
      </button>
    </div>
  </>
);

export function mountSide() {
  mount($('side'), <Side />);
}
