import { drawListing, listing } from '../pages/folder.tsx';
import { runSearch } from '../search/search.tsx';
import { drawTree } from '../sidebar/tree.ts';
import { type Order, order } from '../state.ts';
import { watch } from './signal.ts';

const Choice = ({ value, label, hint }: { value: Order; label: string; hint?: string }) => (
  <button
    type="button"
    data-order={value}
    aria-pressed={() => order.value === value}
    title={hint}
    onClick={() => {
      order.value = value;
    }}
  >
    {label}
  </button>
);

export const OrderSwitch = () => (
  <div class="order" role="group" aria-label="Ordem dos arquivos">
    <Choice value="weight" label="Relevância" hint="Essenciais primeiro, depois os mais usados e com mais código" />
    <Choice value="name" label="A–Z" />
  </div>
);

export function followOrder() {
  watch(order, value => {
    localStorage.order = value;
    drawTree();
    if (location.pathname === '/search') runSearch();
    else if (listing.peek()) drawListing();
  });
}
