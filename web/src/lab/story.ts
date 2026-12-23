import { TIERS } from '../data/lab.ts';
import type { Run, RunSection } from '../types.ts';

export type TierKey = keyof typeof TIERS;

const tierOf = (s: string): TierKey | null => (/TURBOFAN/.test(s) ? 'turbofan' : /MAGLEV/.test(s) ? 'maglev' : /SPARKPLUG/.test(s) ? 'sparkplug' : null);

const ms = (n: number) => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} ms`;

export type Step = { kind: 'up'; tier: TierKey; ms: number; osr: boolean; reason: string } | { kind: 'down'; tier: TierKey | null; how: string; reason: string; offset: string };

export function story(sections: RunSection[]) {
  const steps: Step[] = [],
    marked = new Map<TierKey, string>();
  for (const s of sections) {
    if (s.kind !== 'tier' && s.kind !== 'deopt') continue;
    for (const line of s.text.split('\n')) {
      const marking = /^\[marking .* for optimization to (\w+).*reason: ([^\]]+)\]/.exec(line);
      const done = /^\[completed compiling .*\(target (\w+)\)( OSR)? - took ([\d., ]+) ms\]/.exec(line);
      const bailout = /^\[bailout \(kind: ([^,]+), reason: ([^)]+)\).*?<Code (\w+)>.*?bytecode offset (\d+)/.exec(line);
      if (marking) {
        const tier = tierOf(marking[1]);
        if (tier) marked.set(tier, marking[2].trim());
      } else if (done) {
        const tier = tierOf(done[1]);
        if (tier) steps.push({ kind: 'up', tier, osr: !!done[2], ms: done[3].split(',').reduce((n, x) => n + +x, 0), reason: marked.get(tier) ?? '' });
      } else if (bailout) steps.push({ kind: 'down', how: bailout[1], reason: bailout[2], tier: tierOf(bailout[3]), offset: bailout[4] });
    }
  }
  return steps;
}

export type Stop = { title: string; sub: string; kind: '' | 'hot' | 'bad' };

export function stops(steps: Step[]): Stop[] {
  const out: Stop[] = [{ title: 'Ignition', sub: 'interpretada', kind: '' }];
  for (const s of steps) {
    if (s.kind === 'up') out.push({ title: TIERS[s.tier].name, sub: `${s.osr ? 'OSR · ' : ''}${ms(s.ms)}`, kind: '' });
    else out.push({ title: 'Desotimizou', sub: `${s.reason} · @${s.offset}`, kind: 'bad' });
  }
  const top = out.findLastIndex(s => s.kind !== 'bad');
  if (top > 0) out[top].kind = 'hot';
  return out;
}

export type Fn = { title: string; sections: RunSection[]; steps: Step[] };

export function functionsOf(run: Run): Fn[] {
  const groups = Map.groupBy(
    run.sections.filter(s => s.kind !== 'output'),
    s => s.title,
  );
  const level = (f: Fn) => f.steps.filter(s => s.kind === 'up').length;
  return [...groups].map(([title, sections]) => ({ title, sections, steps: story(sections) })).sort((a, b) => +!a.title - +!b.title || level(b) - level(a));
}

export const anchor = (fn: Fn) => `fn-${fn.title || 'script'}`;

export const summary = (fn: Fn) => {
  const all = stops(fn.steps),
    top = all.findLast(s => s.kind !== 'bad')!;
  return `${all.length > 1 ? `chegou ao ${top.title}` : 'só interpretada'}${all.some(s => s.kind === 'bad') ? ' · desotimizou' : ''}`;
};
