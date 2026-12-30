import { toggleBlame } from './reader/blame.tsx';
import { openCalls } from './reader/calls.tsx';
import { hideCard } from './reader/card.tsx';
import { canvas, repaintMarks } from './reader/code.ts';
import { toggleAll, toggleHere } from './reader/fold.ts';
import { closeFind, openFind } from './reader/find.ts';
import { openJump } from './reader/jump.ts';
import { copyPlace } from './reader/Header.tsx';
import { toggleLog } from './reader/log.tsx';
import { closeRefs, openRefs, refsOpen } from './reader/refs.tsx';
import { go } from './router.tsx';
import { ask, stepFunction } from './search/ask.ts';
import { toggleSide } from './sidebar/toggle.ts';
import { reading, sideOpen, view } from './state.ts';
import { $, urlOf } from './ui/dom.ts';

export const KEYS: [title: string, rows: [keys: string, what: string][]][] = [
  [
    'Ir para',
    [
      ['/', 'Buscar arquivo, símbolo ou texto'],
      ['1 … 9', 'Linha deste arquivo: é só digitar o número'],
      [': Ctrl G', 'Linha deste arquivo'],
      ['@', 'Função deste arquivo'],
    ],
  ],
  [
    'Lendo um arquivo',
    [
      ['[ ]', 'Função anterior e próxima'],
      ['O', 'Trocar entre .cc e .h'],
      ['F', 'Recolher ou expandir o bloco ou a função atual'],
      ['Shift F', 'Recolher ou expandir todas as funções'],
      ['Ctrl F', 'Buscar neste arquivo'],
      ['Y', 'Copiar caminho e linha'],
      ['H', 'Mostrar o histórico de cada linha'],
      ['L', 'Commits deste arquivo'],
      ['R', 'Referências do nome sob o mouse'],
      ['C', 'Quem chama e o que chama a função sob o mouse'],
      ['Shift Clique', 'Referências de um nome'],
      ['Esc', 'Limpar as marcações'],
    ],
  ],
  [
    'Tela',
    [
      ['Ctrl B', 'Mostrar ou esconder a árvore'],
      ['?', 'Estes atalhos'],
    ],
  ],
];

const Keys = () => (
  <>
    <h2>Atalhos</h2>
    {KEYS.map(([title, rows]) => (
      <>
        <h3>{title}</h3>
        <dl>
          {rows.map(([k, what]) => (
            <div>
              <dt>{what}</dt>
              <dd>
                {k.split(' ').map(x => (
                  <kbd>{x}</kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </>
    ))}
  </>
);

export function listenToKeys() {
  $('keys').replaceChildren(<Keys />);
  $('keys').addEventListener('click', e => {
    if (e.target === $('keys')) $('keys').close();
  });
  addEventListener('keydown', e => {
    const mod = e.ctrlKey || e.metaKey,
      key = e.key.toLowerCase(),
      typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
    const act = (fn: () => unknown) => {
      e.preventDefault();
      fn();
    };
    if ((mod && (key === 'p' || key === 'k')) || (key === '/' && !mod && !typing))
      return act(() => {
        hideCard();
        sideOpen.value = true;
        $('q').select();
        $('q').focus();
      });
    if ($('keys').open) return;
    if (key === '?' && !mod && !typing) return act(() => $('keys').showModal());
    if (key === 'y' && !mod && !e.altKey && !typing && view.file) return act(copyPlace);
    if (mod && key === 'g') return act(() => (view.file ? openJump() : ask(':')));
    if (/^\d$/.test(key) && !mod && !e.altKey && !typing && view.file) return act(() => openJump(key));
    if (key === ':' && !mod && !typing && view.file) return act(() => openJump());
    if ((key === ':' || key === '@') && !mod && !typing) return act(() => ask(key));
    if ((key === '[' || key === ']') && !mod && !typing && view.file) return act(() => stepFunction(key === ']' ? 1 : -1));
    if (mod && key === 'b') return act(toggleSide);
    if (mod && key === 'f' && view.file) return act(openFind);
    if (mod && key === 'a' && view.file && !typing)
      return act(() => {
        view.all = true;
        getSelection()?.selectAllChildren(canvas);
      });
    if (key === 'h' && !mod && !e.altKey && !typing && view.file) return act(toggleBlame);
    if (key === 'f' && !mod && !e.altKey && !typing && view.file) return act(e.shiftKey ? toggleAll : toggleHere);
    if (key === 'l' && !mod && !e.altKey && !typing && view.file) return act(toggleLog);
    if (key === 'c' && !mod && !e.altKey && !typing && view.file && view.link) {
      const at = view.link;
      return act(() => {
        hideCard();
        openCalls(at, reading().path);
      });
    }
    if (key === 'r' && !mod && !e.altKey && !typing && view.file && view.link) {
      const at = view.link;
      return act(() => {
        hideCard();
        openRefs(at, reading().path);
      });
    }
    if (e.key === 'Escape') {
      hideCard();
      if (refsOpen() && $('find').hidden) return closeRefs();
      if (!$('find').hidden) return closeFind();
      if (view.file && !typing) {
        view.word = '';
        view.range = null;
        repaintMarks();
      }
    }
    if (key === 'o' && !mod && !e.altKey && !typing && view.file?.companions.length && location.pathname === urlOf(view.file.path)) {
      const file = reading(),
        all = file.companions.map(c => c[1]);
      act(() => go(all[(all.indexOf(file.path) + 1) % all.length], 0));
    }
  });
}
