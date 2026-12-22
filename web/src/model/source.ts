import type { Pair, SourceFile, Sym } from '../types.ts';

interface Entry {
  file?: SourceFile;
  promise: Promise<SourceFile>;
}

interface Meta {
  arch: string;
  arches: Pair[];
  companions: Pair[];
  layer: string;
  outline: [name: string, kind: string, scope: string, line: number, end: number, decl: number][];
  dead?: [number, number][];
  rev?: string;
  torque?: [number, string, number][];
}

export const cache = new Map<string, Entry>();

export function decode(path: string, buffer: ArrayBuffer): SourceFile {
  const head = new Uint32Array(buffer, 0, 2);
  const meta: Meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, head[0])));
  const tokens = new Uint32Array(buffer, 8 + head[0], head[1] * 2);
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(new Uint8Array(buffer, 8 + head[0] + head[1] * 8));
  const lines = [0];
  let widest = 0;
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) {
    widest = Math.max(widest, i - lines[lines.length - 1]);
    if (i + 1 < text.length) lines.push(i + 1);
  }
  widest = Math.max(widest, text.length - lines[lines.length - 1]);
  const outline: Sym[] = meta.outline.map(([name, kind, scope, line, end, decl]) => ({ name, kind, scope, line, end, decl: !!decl }));
  if (text.includes('\t')) widest *= 2;
  const names = new Set(outline.map(s => text.indexOf(s.name, lines[s.line - 1])));
  return { ...meta, path, text, tokens, lines, widest, outline, names, dead: meta.dead ?? [], torque: meta.torque ?? [] };
}

export function load(path: string, response?: Promise<Response>, rev?: string): SourceFile | Promise<SourceFile> {
  const key = rev ? `${path}@${rev}` : path;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit.file ?? hit.promise;
  }
  const promise = (response || fetch(`/api/file?path=${encodeURIComponent(path)}${rev ? `&rev=${encodeURIComponent(rev)}` : ''}`))
    .then(async r => {
      if (!r.ok) throw new Error('missing');
      return (entry.file = decode(path, await r.arrayBuffer()));
    })
    .catch(e => {
      cache.delete(key);
      throw e;
    });
  const entry: Entry = { promise };
  cache.set(key, entry);
  if (cache.size > 48) cache.delete(cache.keys().next().value!);
  promise.catch(() => {});
  return promise;
}

export const loaded = (path: string) => Promise.resolve(load(path));
