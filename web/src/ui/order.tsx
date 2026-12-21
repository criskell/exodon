import { byName } from '../model/relevance.ts';
import { drawListing } from '../pages/folder.tsx';
import { runSearch } from '../search/search.tsx';
import { drawTree } from '../sidebar/tree.ts';
import { app } from '../state.ts';

export function setOrder(order: 'weight' | 'name') {
  localStorage.order = order;
  for (const b of document.querySelectorAll<HTMLElement>('[data-order]')) b.setAttribute('aria-pressed', String(b.dataset.order === order));
  drawTree();
  if (location.pathname === '/search') runSearch();
  else if (app.listing) drawListing();
}

export const OrderSwitch = () => (
  <div class="order" role="group" aria-label="Ordem dos arquivos">
    <button data-order="weight" aria-pressed={!byName()} title="Essenciais primeiro, depois os mais usados e com mais código" onClick={() => setOrder('weight')}>Relevância</button>
    <button data-order="name" aria-pressed={byName()} onClick={() => setOrder('name')}>A–Z</button>
  </div>
);
