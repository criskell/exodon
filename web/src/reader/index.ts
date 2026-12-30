import { listenToCalls } from './calls.tsx';
import { listenForCards } from './card.tsx';
import { listenToCode } from './code.ts';
import { listenToFind } from './find.ts';
import { listenForLinks } from './follow.ts';
import { listenToFolds } from './fold.ts';
import { mountHeader } from './Header.tsx';
import { listenToJump } from './jump.ts';
import { listenToLog } from './log.tsx';
import { listenToMap } from './map.ts';
import { listenToOutline } from './outline.ts';
import { listenToRefs } from './refs.tsx';

export function startReader() {
  mountHeader();
  listenToCode();
  listenToFolds();
  listenToMap();
  listenToOutline();
  listenForLinks();
  listenForCards();
  listenToRefs();
  listenToCalls();
  listenToLog();
  listenToFind();
  listenToJump();
}
