import { LINUX_FOLDER_ICONS } from '../data/linux.ts';
import { underKeys } from '../project.ts';
import { raw } from './jsx-runtime.ts';

export const ICONS: Record<string, string> = {
  shaft: '<path d="M2.8 2.6 11 5v6l-8.2 2.4zM5.6 3.500v9M8.3 4.3v7.4M11 8h3.7M14.7 6.3v3.4"/>',
  anchor: '<circle cx="8" cy="3.4" r="1.8"/><path d="M8 5.2v9M5.4 7.8h5.2M2 9.6c.3 2.8 2.7 4.6 6 4.6s5.7-1.8 6-4.6"/>',
  scan: '<path d="M1.8 5V3.3A1.5 1.5 0 0 1 3.3 1.8H5M11 1.8h1.7a1.5 1.5 0 0 1 1.5 1.5V5M14.2 11v1.7a1.5 1.5 0 0 1-1.5 1.5H11M5 14.2H3.3a1.5 1.5 0 0 1-1.5-1.5V11"/><path d="M4.8 6.4h6.4M4.8 9.6h3.6"/>',
  folder: '<path d="M1.8 4.2a1.5 1.5 0 0 1 1.5-1.5h2.5a1.5 1.5 0 0 1 1.1.5l.9 1h4.9a1.5 1.5 0 0 1 1.5 1.5v6.1a1.5 1.5 0 0 1-1.5 1.5H3.3a1.5 1.5 0 0 1-1.5-1.5z"/>',
  unfolded:
    '<path d="M1.8 11.8V4.2a1.5 1.5 0 0 1 1.5-1.5h2.5a1.5 1.5 0 0 1 1.1.5l.9 1h3.9a1.5 1.5 0 0 1 1.5 1.5V7"/><path d="M4.6 7h9.2a1 1 0 0 1 1 1.3l-1.1 3.9a1.5 1.5 0 0 1-1.4 1.1H2.8a1 1 0 0 1-1-1.3l1.4-4A1.5 1.5 0 0 1 4.6 7z"/>',
  tree: '<path d="M8 5.2V8M3.8 10.6V8h8.4v2.6"/><circle cx="8" cy="3.4" r="1.9"/><circle cx="3.8" cy="12.5" r="1.9"/><circle cx="12.2" cy="12.5" r="1.9"/>',
  flame:
    '<path d="M8.3 1.5c.4 2.6 4.5 4.1 4.5 7.9a4.8 4.8 0 0 1-9.6 0c0-1.8.9-3.2 2-4.1.2 1 .7 1.7 1.4 2 0-2.3.4-4.3 1.7-5.8zM8 14.2a2.2 2.2 0 0 1-2.2-2.2c0-1.2 1.3-1.9 2-3 1.2.9 2.4 1.8 2.4 3A2.2 2.2 0 0 1 8 14.2z"/>',
  plug: '<path d="M8 1.3v2.5M6.1 3.8h3.8l.7 3.8H5.4zM4 7.6h8v2.7H4zM8 10.3v2.2M10.8 10.3v4.2H7.6"/>',
  train:
    '<path d="M4.9 1.7h6.2a1.6 1.6 0 0 1 1.6 1.3l1.2 5.7a2 2 0 0 1-2 2.4H4.1a2 2 0 0 1-2-2.4L3.3 3a1.6 1.6 0 0 1 1.6-1.3z"/><path d="M2.9 6.5h10.2M2.5 14.3h11"/><path class="dot" d="M5 8.8h.01M11 8.8h.01"/>',
  fan: '<circle cx="8" cy="8" r="6.5"/><g class="spin"><path transform="rotate(0 8 8)" d="M8 6.6C6.9 5.3 7.2 3.5 8.9 2.6"/><path transform="rotate(60 8 8)" d="M8 6.6C6.9 5.3 7.2 3.5 8.9 2.6"/><path transform="rotate(120 8 8)" d="M8 6.6C6.9 5.3 7.2 3.5 8.9 2.6"/><path transform="rotate(180 8 8)" d="M8 6.6C6.9 5.3 7.2 3.5 8.9 2.6"/><path transform="rotate(240 8 8)" d="M8 6.6C6.9 5.3 7.2 3.5 8.9 2.6"/><path transform="rotate(3 8 8)" d="M8 6.6C6.9 5.3 7.2 3.5 8.9 2.6"/></g><circle class="solid" cx="8" cy="8" r="1.3"/>',
  cube: '<path d="M8 1.5 13.8 4.7v6.6L8 14.5l-5.8-3.2V4.7z"/><path d="M2.4 4.8 8 8l5.6-3.2M8 8v6.3"/>',
  slots:
    '<rect class="solid" x="2" y="2" width="5" height="5" rx="1.3"/><rect x="9" y="2" width="5" height="5" rx="1.3"/><rect x="2" y="9" width="5" height="5" rx="1.3"/><rect x="9" y="9" width="5" height="5" rx="1.3"/>',
  nut: '<path d="M4.9 2.5h6.2L14.3 8l-3.2 5.5H4.9L1.7 8z"/><circle cx="8" cy="8" r="2.3"/>',
  heap: '<rect x="1.8" y="8.8" width="5.7" height="5.2" rx="1.2"/><rect x="8.5" y="8.8" width="5.7" height="5.2" rx="1.2"/><rect x="5.2" y="2.4" width="5.7" height="5.2" rx="1.2"/>',
  back: '<path d="M5.8 2.8 2.5 6.1l3.3 3.3M2.8 6.1h6.9a3.7 3.7 0 0 1 0 7.4H5.5"/>',
  flask: '<path d="M6.3 1.8v4.4l-3.7 6a1.4 1.4 0 0 0 1.2 2.1h8.4a1.4 1.4 0 0 0 1.2-2.1l-3.7-6V1.8"/><path d="M5 1.8h6M4.3 10h7.4"/>',
  star: '<path d="M10 2.5v6.5M7.2 4.1l5.6 3.3M12.8 4.1 7.2 7.4"/><circle cx="3.8" cy="12.3" r="1.3"/>',
  tq: '<path d="M8 1.3 13.8 4.6v6.8L8 14.7 2.2 11.4V4.6z"/><path d="M5.8 6h4.4M8 6v4.6"/>',
  md: '<path d="M1.8 11.5v-7L4.5 8l2.7-3.5v7M11.8 4.5v6.3M9.5 8.7l2.3 2.5 2.3-2.5"/>',
  json: '<path d="M6 2.5c-2 0-2 1.2-2 2.7S3.5 8 2 8c1.5 0 2 1.2 2 2.8s0 2.7 2 2.7M10 2.5c2 0 2 1.2 2 2.7S12.5 8 14 8c-1.5 0-2 1.2-2 2.8s0 2.7-2 2.7"/>',
  sh: '<path d="M2.5 4 6.5 8l-4 4M8.5 12.5h5"/>',
  wasm: '<path d="M2 2h3.9a2.1 2.1 0 0 0 4.2 0H14v12H2z"/><path d="M4.2 8l.9 3.6L6.2 8.5l1.1 3.1.9-3.6M9.8 11.6 11 8l1.2 3.6"/>',
  play: '<circle cx="8" cy="8" r="6.3"/><path class="solid" d="M6.7 5.3v5.4L11 8z"/>',
  gear: '<circle cx="8" cy="8" r="4.3"/><circle cx="8" cy="8" r="1.5"/><path d="M8 1.5v2.2M8 12.3v2.2M1.5 8h2.2M12.3 8h2.2M3.4 3.4 5 5M11 11l1.6 1.6M12.6 3.4 11 5M5 11l-1.6 1.6"/>',
  code: '<path d="M4.6 4.2 1.7 8l2.9 3.8M11.4 4.2 14.3 8l-2.9 3.8"/><path d="M9.2 3 6.8 13"/>',
  split: '<path d="M5 8h1.5l4-4M6.5 8l4 4"/><circle cx="3.2" cy="8" r="1.7"/><circle cx="12" cy="3.5" r="1.7"/><circle cx="12" cy="12.5" r="1.7"/>',
  chain: '<path d="M7 4.7l1.5-1.5a3 3 0 0 1 4.3 4.3L11.3 9"/><path d="M9 11.3l-1.5 1.5a3 3 0 0 1-4.3-4.3L4.7 7"/><path d="M6.3 9.7l3.4-3.4"/>',
  quote: '<path d="M6.3 3.7C3.8 4.7 2.3 6.5 2.3 9.3v2.9h4V8.6H2.4M13.7 3.7c-2.5 1-4 2.8-4 5.6v2.9h4V8.6H9.8"/>',
  hash: '<path d="M6.3 2 4.7 14M11.3 2 9.7 14"/><path d="M2.5 5.7h11.5M2 10.3h11.5"/>',
  date: '<rect x="1.9" y="3" width="12.2" height="11.2" rx="1.8"/><path d="M1.9 6.7h12.2M5 1.5v3M11 1.5v3"/>',
  photo: '<path d="M5.4 2.7h5.2l1 1.7h1.2a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5H3.2a1.5 1.5 0 0 1-1.5-1.5v-6a1.5 1.5 0 0 1 1.5-1.5h1.2z"/><circle cx="8" cy="8.7" r="2.5"/>',
  shield: '<path d="M8 1.5 13.5 3.6v3.9c0 3.4-2.2 5.8-5.5 7-3.3-1.2-5.5-3.6-5.5-7V3.6z"/><path d="M5.6 7.9l1.7 1.7 3.1-3.3"/>',
  bug: '<path d="M5 6.3h6v4a3 3 0 0 1-6 0zM5.7 6.3V5.2a2.3 2.3 0 0 1 4.6 0v1.1M5 7.7 2.3 6.2M11 7.7l2.7-1.5M5 10H2M11 10h3M5.6 12.2l-2.3 1.7M10.4 12.2l2.3 1.7"/>',
  lens: '<circle cx="7" cy="7" r="4.7"/><path d="M10.5 10.5l3.7 3.7"/>',
  pulse: '<path d="M1.2 8.5h2.6L6 3l3.5 10 2-4.5h3.3"/>',
  chart: '<path d="M3 13.5V8.5M8 13.5v-11M13 13.5v-7"/>',
  flag: '<path d="M3.3 14.5v-12h9.4l-2 3.2 2 3.2H3.3"/>',
  zone: '<path d="M2.3 5V2.3H5M11 2.3h2.7V5M13.7 11v2.7H11M5 13.7H2.3V11M5.8 5.8h4.4v4.4H5.8z"/>',
  door: '<path d="M8 2h4.5a1.3 1.3 0 0 1 1.3 1.3v9.4a1.3 1.3 0 0 1-1.3 1.3H8M2 8h7.5M6.5 5l3 3-3 3"/>',
  bytes: '<path d="M2 3.5h3.5M9 3.5h5M2 8h7M12.5 8H14M2 12.5h2M7.5 12.5H14"/>',
  up: '<path d="M13 13H8.5a3 3 0 0 1-3-3V3.3M2.3 6.5l3.2-3.2 3.2 3.2"/>',
  pair: '<path d="M10.3 1.5H7a1.3 1.3 0 0 0-1.3 1.3v7a1.3 1.3 0 0 0 1.3 1.3h5.4a1.3 1.3 0 0 0 1.3-1.3V4.9zM10.3 1.5v3.4h3.4M5.7 4.8H3.9a1.3 1.3 0 0 0-1.3 1.3v7.1a1.3 1.3 0 0 0 1.3 1.3h5.4a1.3 1.3 0 0 0 1.3-1.3v-2.1"/>',
  cols: '<path d="M2 3.5h4.5M9.5 3.5H14M2 8h4.5M9.5 8H14M2 12.5h4.5M9.5 12.5H14"/>',
  files: '<path d="M2 3h5M9.5 8H14M9.5 13H14"/><path d="M4 5.5V13h3M4 8h3"/>',
  page: '<path d="M9.2 1.8H4.6a1.3 1.3 0 0 0-1.3 1.3v9.8a1.3 1.3 0 0 0 1.3 1.3h6.8a1.3 1.3 0 0 0 1.3-1.3V5.3zM9.2 1.8v3.5h3.5"/>',
  rows: '<path d="M2.5 4h11M2.5 8h11M2.5 12h11"/>',
  text: '<path d="M2.5 4h11M2.5 8h7M2.5 12h9"/>',
};
const V8_FOLDER_ICONS: Record<string, string> = {
  'src/parsing': 'scan',
  'src/ast': 'tree',
  'src/interpreter': 'flame',
  'src/baseline': 'plug',
  'src/maglev': 'train',
  'src/compiler': 'fan',
  'src/compiler/turboshaft': 'shaft',
  'src/objects': 'cube',
  'src/ic': 'slots',
  'src/builtins': 'nut',
  'src/heap': 'heap',
  'src/deoptimizer': 'back',
  'src/torque': 'tq',
  'src/wasm': 'wasm',
  'src/regexp': 'star',
  test: 'flask',
  testing: 'flask',
  'src/execution': 'play',
  'src/runtime': 'gear',
  'src/codegen': 'code',
  'src/compiler-dispatcher': 'split',
  'src/tasks': 'split',
  'src/handles': 'chain',
  'src/strings': 'quote',
  'src/numbers': 'hash',
  'src/bigint': 'hash',
  'src/date': 'date',
  'src/json': 'json',
  'src/snapshot': 'photo',
  'src/sandbox': 'shield',
  'src/trap-handler': 'shield',
  'src/debug': 'bug',
  'src/inspector': 'lens',
  'src/tracing': 'pulse',
  'src/diagnostics': 'pulse',
  'src/profiler': 'chart',
  'src/libsampler': 'chart',
  'src/logging': 'text',
  'src/flags': 'flag',
  'src/zone': 'zone',
  'src/api': 'door',
  include: 'door',
  'src/d8': 'sh',
  'src/roots': 'anchor',
  'src/init': 'play',
  tools: 'gear',
  docs: 'md',
};

export const FOLDER_ICONS: Record<string, string> = { ...underKeys('v8', V8_FOLDER_ICONS), ...underKeys('linux', LINUX_FOLDER_ICONS), v8: 'flame', linux: 'gear' };

export const FILE_ICONS: Record<string, string> = { md: 'md', json: 'json', yaml: 'json', yml: 'json', sh: 'sh', gn: 'gear', gni: 'gear', bazel: 'gear', wasm: 'wasm' };
export const icon = (name: string) => `<svg class="icon i-${name}" viewBox="0 0 16 16">${ICONS[name]}</svg>`;
export const fileIcon = (path: string) => icon(FILE_ICONS[/\.(\w+)$/.exec(path)?.[1].toLowerCase() ?? ''] || 'page');
export const Icon = ({ name }: { name: string }) => raw(icon(name));
export const FileIcon = ({ path }: { path: string }) => raw(fileIcon(path));

export const placeIcon = (path: string) => {
  for (let p = path; p; p = p.slice(0, Math.max(0, p.lastIndexOf('/')))) if (FOLDER_ICONS[p]) return icon(FOLDER_ICONS[p]);
  return icon('folder');
};
