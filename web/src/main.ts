import { launch } from './boot.ts';
import { exposeForTests } from './debug.ts';
import { listenToKeys } from './keys.tsx';
import { defineArt } from './pages/art.ts';
import { listenToLab } from './pages/run.tsx';
import { startReader } from './reader/index.ts';
import { listenToNavigation } from './router.tsx';
import { listenToSearch } from './search/search.tsx';
import { startSidebar } from './sidebar/index.ts';

startSidebar();
startReader();
listenToSearch();
listenToLab();
listenToKeys();
listenToNavigation();
defineArt();
exposeForTests();
launch();
