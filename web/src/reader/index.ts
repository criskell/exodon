import { listenForCards } from './card.tsx';
import { listenToRefs } from './refs.tsx';
import { listenToCode } from './code.ts';
import { listenToFind } from './find.ts';
import { listenForLinks } from './follow.ts';
import { mountHeader } from './Header.tsx';
import { listenToMap } from './map.ts';
import { listenToOutline } from './outline.ts';

export function startReader() {
  mountHeader();
  listenToCode();
  listenToMap();
  listenToOutline();
  listenForLinks();
  listenForCards();
  listenToRefs();
  listenToFind();
}
