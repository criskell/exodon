import { bytecodeHelp } from '../data/lab.ts';
import type { Run } from '../types.ts';
import { urlOf } from '../ui/dom.ts';

const ROLE = { ignition: 'Ignition', maglev: 'Maglev', turbofan: 'TurboFan', codegen: 'Codegen' } as const;

export const NodeCard = ({ name, run, op }: { name: string; run: Run; op: boolean }) => {
  const def = run.names[name],
    roles = run.roles?.[name] ?? [],
    help = op ? bytecodeHelp(name) : undefined;
  return (
    <div class="roles">
      <p class="roles-head">
        <code>{name}</code>
        <span>{op ? 'instrução de bytecode' : roles.length ? 'nó do Maglev' : ''}</span>
      </p>
      {help && <p class="roles-help">{help}</p>}
      {(def || roles.length > 0) && (
        <p class="roles-links">
          {def && (
            <a href={urlOf(def.path, def.line)} title={`${def.path}:${def.line}`}>
              Definição
            </a>
          )}
          {roles.map(r => (
            <a class={`role-${r.role}`} href={urlOf(r.path, r.line)} title={`${r.path}:${r.line}`}>
              {ROLE[r.role]}
            </a>
          ))}
        </p>
      )}
    </div>
  );
};
