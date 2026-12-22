import type { Params } from '../types.ts';

export const query = (params: Params) =>
  new URLSearchParams(
    Object.entries(params)
      .filter(([, v]) => v !== '' && v !== undefined && v !== false)
      .map(([k, v]) => [k, String(v)]),
  );

export async function getJSON<T>(route: string, params: Params, signal?: AbortSignal): Promise<T> {
  const r = await fetch(`/api/${route}?${query(params)}`, { signal });
  if (!r.ok) throw new Error(await r.text());
  return r.json();
}
