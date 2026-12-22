import { effect, Signal } from './signal.ts';

type Static = Node | string | number | boolean | null | undefined;
export type Child = Static | Signal<Child> | (() => Child) | Child[];
type Value<T> = T | Signal<T> | (() => T);

type Handler<E extends Event> = (event: E & { currentTarget: HTMLElement }) => void;

export interface Attributes {
  children?: Child;
  html?: Value<string>;
  class?: Value<string | undefined>;
  style?: string;
  hidden?: Value<boolean>;
  ref?: (el: HTMLElement) => void;
  onClick?: Handler<MouseEvent>;
  onChange?: Handler<Event>;
  onInput?: Handler<Event>;
  onSubmit?: Handler<SubmitEvent>;
  onKeyDown?: Handler<KeyboardEvent>;
  [attribute: string]: unknown;
}

export type Component<P = object> = (props: P & { children?: Child }) => Node;

const SVG = 'http://www.w3.org/2000/svg';
const DRAWN = new Set(['svg', 'path', 'circle', 'rect', 'line', 'polyline', 'g', 'defs', 'marker', 'pattern', 'text']);

const live = (fn: unknown): fn is Signal<unknown> | (() => unknown) => fn instanceof Signal || typeof fn === 'function';
const read = (v: Signal<unknown> | (() => unknown)) => (v instanceof Signal ? v.value : v());

function bind(node: Node, fn: () => void) {
  let seen = false;
  effect(stop => {
    if (node.isConnected) seen = true;
    else if (seen) return stop();
    fn();
  });
}

function setAttribute(el: Element, key: string, value: unknown) {
  if (key === 'html') el.innerHTML = String(value ?? '');
  else if (key === 'hidden' && el instanceof HTMLElement) el.hidden = !!value;
  else if (key.startsWith('aria-') && value !== null && value !== undefined) el.setAttribute(key, String(value));
  else if (value === null || value === undefined || value === false) el.removeAttribute(key);
  else el.setAttribute(key, value === true ? '' : String(value));
}

function nodesOf(child: Child, out: Node[] = []): Node[] {
  if (child === null || child === undefined || child === false || child === true) return out;
  if (Array.isArray(child)) for (const c of child) nodesOf(c, out);
  else if (live(child)) {
    const start = document.createComment(''),
      end = document.createComment('');
    let first: Node[] = [],
      initial = true;
    bind(start, () => {
      const nodes = nodesOf(read(child) as Child);
      if (initial) {
        initial = false;
        first = nodes;
        return;
      }
      const parent = end.parentNode;
      if (!parent) return;
      while (start.nextSibling && start.nextSibling !== end) start.nextSibling.remove();
      for (const n of nodes) parent.insertBefore(n, end);
    });
    out.push(start, ...first, end);
  } else out.push(child instanceof Node ? child : document.createTextNode(String(child)));
  return out;
}

export function append(parent: Node, child: Child) {
  for (const n of nodesOf(child)) parent.appendChild(n);
}

export function jsx(type: string | Component<Attributes>, props: Attributes): Node {
  if (typeof type === 'function') return type(props);
  const el = DRAWN.has(type) ? document.createElementNS(SVG, type) : document.createElement(type);
  for (const key in props) {
    const value = props[key];
    if (key === 'children') continue;
    if (key === 'ref') (value as (el: Element) => void)(el);
    else if (key[0] === 'o' && key[1] === 'n' && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value as EventListener);
    else if (live(value)) bind(el, () => setAttribute(el, key, read(value)));
    else setAttribute(el, key, value);
  }
  if (props.html === undefined) append(el, props.children);
  return el;
}

export const jsxs = jsx;

export function Fragment({ children }: { children?: Child }): Node {
  const fragment = document.createDocumentFragment();
  append(fragment, children);
  return fragment;
}

export function raw(html: string): Node {
  const t = document.createElement('template');
  t.innerHTML = html;
  return t.content;
}

export function mount(host: Element, node: Node) {
  host.replaceChildren(node);
}

export namespace JSX {
  export type Element = Node;
  export interface ElementChildrenAttribute {
    children: object;
  }
  export interface IntrinsicElements {
    [tag: string]: Attributes;
  }
}
