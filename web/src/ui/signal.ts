interface Effect {
  run: () => void;
  deps: Set<Set<Effect>>;
}

let current: Effect | null = null;
let depth = 0;
const pending = new Set<Effect>();

export class Signal<T> {
  #value: T;
  #subscribers = new Set<Effect>();

  constructor(value: T) {
    this.#value = value;
  }
  get value() {
    if (current) {
      this.#subscribers.add(current);
      current.deps.add(this.#subscribers);
    }
    return this.#value;
  }
  set value(next: T) {
    if (Object.is(next, this.#value)) return;
    this.#value = next;
    for (const e of Array.from(this.#subscribers)) {
      if (depth) pending.add(e);
      else e.run();
    }
  }
  peek() {
    return this.#value;
  }
  update(change: (value: T) => T) {
    this.value = change(this.#value);
  }
}

export const signal = <T>(value: T) => new Signal(value);

const forget = (e: Effect) => {
  for (const d of e.deps) d.delete(e);
  e.deps.clear();
};

export function effect(fn: (stop: () => void) => void): () => void {
  const e: Effect = {
    deps: new Set(),
    run() {
      forget(e);
      const outer = current;
      current = e;
      try {
        fn(stop);
      } finally {
        current = outer;
      }
    },
  };
  const stop = () => forget(e);
  e.run();
  return stop;
}

export function untrack<T>(fn: () => T): T {
  const outer = current;
  current = null;
  try {
    return fn();
  } finally {
    current = outer;
  }
}

export function watch<T>(source: Signal<T> | (() => T), react: (value: T) => void): () => void {
  let first = true;
  return effect(() => {
    const value = source instanceof Signal ? source.value : source();
    if (first) first = false;
    else untrack(() => react(value));
  });
}

export function batch(fn: () => void) {
  depth++;
  try {
    fn();
  } finally {
    if (!--depth) {
      const list = [...pending];
      pending.clear();
      for (const e of list) e.run();
    }
  }
}

export function computed<T>(fn: () => T): Signal<T> {
  const s = new Signal<T>(undefined as T);
  effect(() => {
    s.value = fn();
  });
  return s;
}
