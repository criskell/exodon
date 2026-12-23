import { DEOPT_KINDS, deoptReason } from '../data/lab.ts';
import type { Run } from '../types.ts';
import { urlOf } from '../ui/dom.ts';
import { type Step, stops } from './story.ts';

function Reason({ reason, run }: { reason: string; run: Run }) {
  const at = run.reasons[reason];
  return at ? (
    <a class="lab-reason" href={urlOf(at.path, at.line)} title={`${at.path}:${at.line}`}>
      {reason}
    </a>
  ) : (
    <code class="lab-reason">{reason}</code>
  );
}

const W = 196,
  H = 58,
  GAP = 64;

export function Path({ steps }: { steps: Step[] }) {
  const all = stops(steps),
    width = all.length * W + (all.length - 1) * GAP,
    fell = all.findIndex(s => s.kind === 'bad');
  const fit = (text: string, size: number) => text.slice(0, Math.floor((W - 28) / (size * 0.6)));
  return (
    <div class="lab-path">
      <svg viewBox={`-4 0 ${width + 8} ${H + (fell > 0 ? 56 : 18)}`} style={`width:${width + 8}px;height:${H + (fell > 0 ? 56 : 18)}px`} role="img" aria-label={all.map(s => s.title).join(' → ')}>
        <defs>
          <marker id="px-arrow" class="px-arrow" viewBox="0 0 12 20" refX="12" refY="10" markerWidth="12" markerHeight="20" markerUnits="userSpaceOnUse" orient="auto">
            <path d="M0,0H4V4H8V8H12V12H8V16H4V20H0Z" />
          </marker>
          <marker id="px-back" class="px-arrow back" viewBox="0 0 12 20" refX="12" refY="10" markerWidth="12" markerHeight="20" markerUnits="userSpaceOnUse" orient="auto">
            <path d="M0,0H4V4H8V8H12V12H8V16H4V20H0Z" />
          </marker>
          <pattern id="px-dust" class="px-dust" width="16" height="12" patternUnits="userSpaceOnUse">
            <path d="M0,0h4v4h-4zM8,0h4v4h-4zM4,4h4v4h-4zM12,8h4v4h-4z" />
          </pattern>
        </defs>
        {all.slice(1).map((s, i) => (
          <path class={`px-wire${s.kind === 'bad' ? ' bad' : ''}`} d={`M${i * (W + GAP) + W},${H / 2}H${(i + 1) * (W + GAP) - 2}`} marker-end="url(#px-arrow)" />
        ))}
        {fell > 0 && <path class="px-wire back" d={`M${fell * (W + GAP) + W / 2},${H + 12}V${H + 40}H${W / 2}V${H + 16}`} marker-end="url(#px-back)" />}
        {all.map((s, i) => {
          const x = i * (W + GAP);
          return (
            <g class={`px-node ${s.kind}`}>
              <rect class="px-fall" x={x + 4} y={H} width={W - 8} height="10" fill="url(#px-dust)" />
              <path class="px-body" d={`M${x + 4},0H${x + W - 4}V4H${x + W}V${H - 4}H${x + W - 4}V${H}H${x + 4}V${H - 4}H${x}V4H${x + 4}Z`} />
              <text class="px-title" x={x + 14} y="27">
                {fit(s.title, 20)}
              </text>
              <text class="px-sub" x={x + 14} y="45">
                {fit(s.sub, 13)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function Falls({ steps, run }: { steps: Step[]; run: Run }) {
  return (
    <>
      {steps.flatMap(f =>
        f.kind === 'down'
          ? [
              <p class="lab-fall" title={`Desotimização ${DEOPT_KINDS[f.how] ?? f.how}.`}>
                <strong>Por que desotimizou?</strong> {deoptReason(f.reason) ?? ''} Voltou ao Ignition no bytecode @{f.offset}. <Reason reason={f.reason} run={run} />
              </p>,
            ]
          : [],
      )}
    </>
  );
}
