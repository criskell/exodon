import { followOrder } from '../ui/order.tsx';
import { mountRail } from './Rail.tsx';
import { mountSide } from './Side.tsx';
import { followSide } from './toggle.ts';
import { createTree } from './tree.ts';

export function startSidebar() {
  mountRail();
  mountSide();
  createTree();
  followSide();
  followOrder();
}
