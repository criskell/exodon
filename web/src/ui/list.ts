import { closest, escapeHTML } from './dom.ts';

export type Row = [cls: string, body: string, title?: string];

export class List<T> {
  items: T[] = [];
  active = -1;
  from = 0;
  to = 0;
  readonly inner: HTMLDivElement;
  pad?: (i: number) => number;

  constructor(
    readonly host: HTMLElement,
    readonly height: number,
    readonly draw: (item: T, i: number) => Row,
    readonly pick: (item: T, e: Event, i: number) => void,
  ) {
    host.classList.add('list');
    host.tabIndex = 0;
    this.inner = host.appendChild(document.createElement('div'));
    host.addEventListener('scroll', () => this.render(), { passive: true });
    new ResizeObserver(() => this.render(true)).observe(host);
    host.addEventListener('click', e => {
      const i = this.indexOf(e.target);
      if (i >= 0) this.pick(this.items[i], e, i);
    });
    host.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        this.move(e.key === 'ArrowDown' ? 1 : -1);
      } else if (e.key === 'Enter' && this.items[this.active]) {
        this.pick(this.items[this.active], e, this.active);
      }
    });
  }
  indexOf(el: EventTarget | null) {
    const row = closest(el instanceof Element ? el : null, '.row');
    return row ? +row.dataset.i! : -1;
  }
  set(items: T[], active = -1, keepScroll = false) {
    this.items = items;
    this.active = active;
    this.inner.style.height = `${items.length * this.height}px`;
    if (!keepScroll) this.host.scrollTop = 0;
    this.render(true);
  }
  render(force = false) {
    const h = this.host.clientHeight;
    if (!h) return;
    const from = Math.max(0, Math.floor(this.host.scrollTop / this.height) - 8);
    const to = Math.min(this.items.length, Math.ceil((this.host.scrollTop + h) / this.height) + 8);
    if (!force && from === this.from && to === this.to) return;
    this.from = from;
    this.to = to;
    let html = '';
    for (let i = from; i < to; i++) {
      const [cls, body, title] = this.draw(this.items[i], i);
      html += `<div class="row ${cls}${i === this.active ? ' on' : ''}" data-i="${i}" title="${escapeHTML(title || '')}" style="top:${i * this.height}px;height:${this.height}px">${body}</div>`;
    }
    this.inner.innerHTML = html;
  }
  move(d: number) {
    const i = this.active + d;
    if (!this.items[i]) return;
    this.activate(i);
  }
  activate(i: number, center = false) {
    this.active = i;
    const top = i * this.height,
      h = this.host.clientHeight,
      at = this.host.scrollTop,
      pad = this.pad?.(i) || 0;
    if (top < at + pad || top + this.height > at + h) {
      this.host.scrollTop = center ? top - h / 2 : top < at + pad ? top - pad : top + this.height - h;
    }
    this.render(true);
  }
}
