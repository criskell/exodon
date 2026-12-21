export type Child = Node | string | number | boolean | null | undefined | Child[];

type Handler<E extends Event> = (event: E & { currentTarget: HTMLElement }) => void;

export interface Attributes {
  children?: Child;
  html?: string;
  class?: string;
  style?: string;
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
const DRAWN = new Set(['svg', 'path', 'circle', 'rect', 'line', 'polyline', 'g']);

export function append(parent: Node, child: Child) {
  if (child === null || child === undefined || child === false || child === true) return;
  if (Array.isArray(child)) for (const c of child) append(parent, c);
  else parent.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
}

export function jsx(type: string | Component<Attributes>, props: Attributes): Node {
  if (typeof type === 'function') return type(props);
  const el = DRAWN.has(type) ? document.createElementNS(SVG, type) as unknown as HTMLElement : document.createElement(type);
  for (const key in props) {
    const value = props[key];
    if (key === 'children' || value === null || value === undefined) continue;
    if (key === 'html') el.innerHTML = value as string;
    else if (key === 'ref') (value as (el: HTMLElement) => void)(el);
    else if (key[0] === 'o' && key[1] === 'n' && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value as EventListener);
    else if (key.startsWith('aria-')) el.setAttribute(key, String(value));
    else if (value !== false) el.setAttribute(key, value === true ? '' : String(value));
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

export namespace JSX {
  export type Element = Node;
  export interface ElementChildrenAttribute {
    children: object;
  }
  export interface IntrinsicElements {
    [tag: string]: Attributes;
  }
}
