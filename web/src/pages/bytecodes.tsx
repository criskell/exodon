import { booted } from '../boot.ts';
import { FAMILIES } from '../data/stages.ts';
import { app } from '../state.ts';
import { symbolURL } from '../ui/format.ts';
import { page, swap } from '../ui/page.ts';

const Bytecodes = ({ groups }: { groups: Map<string, string[]> }) => <>
  <h1>Bytecodes</h1>
  <p class="lead">As instruções que o Ignition executa. Cada uma leva à implementação dela em todos os compiladores.</p>
  {FAMILIES.filter(([f]) => groups.has(f)).map(([f]) => <>
    <h2>{f}</h2>
    <ul class="names">{groups.get(f)!.map(n => <li><a href={symbolURL(n)}>{n}</a></li>)}</ul>
  </>)}
</>;

export async function bytecodes(top?: number) {
  const visit = ++app.visit;
  await booted;
  if (visit !== app.visit) return;
  const usual = app.bytecodes.map(b => b[0]).filter(n => !/^(Star\d|DebugBreak|Wide|ExtraWide|Illegal)/.test(n));
  const groups = Map.groupBy(usual, n => FAMILIES.find(([, re]) => re.test(n))![0]);
  return swap(() => visit === app.visit && page(<Bytecodes groups={groups} />, 'Bytecodes', top));
}
