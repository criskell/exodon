import { measure } from '../reader/code.ts';
import { isProjectName, type ProjectName } from '../project.ts';
import { repo } from '../state.ts';

export const SHADES: Record<string, string[]> = { dark: ['#16306f', '#1f4bb8', '#2f6bff', '#6fa6ff', '#b8d6ff', '#f2f8ff'], light: ['#d3e0fb', '#a9c3fa', '#7ba4f8', '#4a80f6', '#1c59f5', '#0b2f94'] };
const FALLBACK_WORDS: Record<ProjectName, string> = { v8: 'Ldar Star Add Return ', linux: 'read write openat mmap clone ' };
const build = (name: ProjectName) => {
  const TUBE = 0.2,
    SIDES = 40,
    out: number[] = [];
  const stroke = (curve: (t: number) => number[], steps: number) => {
    for (let i = 0; i < steps; i++) {
      const t = i / steps,
        c = curve(t),
        d = curve(t + 0.0005);
      let x = d[0] - c[0],
        y = d[1] - c[1],
        z = d[2] - c[2],
        l = Math.hypot(x, y, z);
      x /= l;
      y /= l;
      z /= l;
      l = Math.hypot(x, y) || 1;
      const nx = y / l,
        ny = -x / l,
        bx = -z * ny,
        by = z * nx,
        bz = x * ny - y * nx;
      for (let j = 0; j < SIDES; j++) {
        const a = (j / SIDES) * Math.PI * 2,
          u = Math.cos(a),
          v = Math.sin(a),
          n = [nx * u + bx * v, ny * u + by * v, bz * v];
        out.push(c[0] + n[0] * TUBE, c[1] + n[1] * TUBE, c[2] + n[2] * TUBE, ...n);
      }
    }
  };
  if (name === 'linux')
    stroke(t => {
      const a = t * Math.PI * 2;
      return [0.3 * (Math.sin(a) + 2 * Math.sin(2 * a)), 0.3 * (Math.cos(a) - 2 * Math.cos(2 * a)), -0.3 * Math.sin(3 * a)];
    }, 900);
  else {
    stroke(t => [-1.62 + 0.64 * t, 0.92 - 1.84 * t, 0], 120);
    stroke(t => [-0.34 - 0.64 * t, 0.92 - 1.84 * t, 0], 120);
    stroke(t => {
      const a = t * Math.PI * 2;
      return [0.94 + 0.62 * Math.sin(2 * a) * (1 - 0.12 * Math.cos(a)), 0.92 * Math.cos(a), 0.14 * Math.sin(a)];
    }, 360);
  }
  return new Float32Array(out);
};
const SOLIDS: Record<ProjectName, Float32Array> = { v8: build('v8'), linux: build('linux') };

export function defineArt() {
  customElements.define(
    'v8-art',
    class extends HTMLElement {
      words = '';
      shape = '';
      stop = () => {};
      connectedCallback() {
        const canvas = this.firstElementChild as HTMLCanvasElement,
          g = canvas.getContext('2d')!,
          still = matchMedia('(prefers-reduced-motion: reduce)').matches;
        let cols = 0,
          rows = 0,
          cw = 0,
          ch = 0,
          W = 0,
          H = 0,
          raf = 0,
          last = 0,
          seen = false,
          depth = new Float32Array(0),
          light = new Int8Array(0),
          tx = 0,
          ty = 0,
          gx = 0,
          gy = 0;
        const text = (name: ProjectName) => {
          const list = repo.entries[name];
          return list.length ? `${list.map(b => b[0].replace(/^sys_/, '')).join(' ')} ` : FALLBACK_WORDS[name];
        };
        const draw = (ms: number) => {
          raf = seen && !still ? requestAnimationFrame(draw) : 0;
          if (ms - last < 32 && !still) return;
          last = ms;
          const s = still ? 0 : ms / 1000;
          gx += (tx - gx) * 0.06;
          gy += (ty - gy) * 0.06;
          const a = Math.sin(s * 0.5) * 0.55 + gx * 0.3,
            b = 0.14 + Math.sin(s * 0.37) * 0.14 + gy * 0.2;
          const ca = Math.cos(a),
            sa = Math.sin(a),
            cb = Math.cos(b),
            sb = Math.sin(b),
            k = Math.min(W / 4.2, H / 2.7) * 4;
          const shape = this.dataset.shape ?? '',
            name: ProjectName = isProjectName(shape) ? shape : 'v8',
            solid = SOLIDS[name];
          if (this.shape !== this.dataset.shape) {
            this.shape = this.dataset.shape ?? '';
            this.words = '';
          }
          depth.fill(-9);
          light.fill(-1);
          for (let i = 0; i < solid.length; i += 6) {
            const X = solid[i],
              Y = solid[i + 1],
              Z = solid[i + 2];
            const x = X * ca + Z * sa,
              w = -X * sa + Z * ca,
              y = Y * cb - w * sb,
              z = Y * sb + w * cb,
              p = k / (4 - z);
            const c = ((W / 2 + x * p) / cw) | 0,
              r = ((H / 2 - y * p) / ch) | 0;
            if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
            const q = r * cols + c;
            if (z <= depth[q]) continue;
            depth[q] = z;
            const nx = solid[i + 3] * ca + solid[i + 5] * sa,
              nw = -solid[i + 3] * sa + solid[i + 5] * ca;
            const ny = solid[i + 4] * cb - nw * sb,
              nz = solid[i + 4] * sb + nw * cb;
            light[q] = Math.min(5, (Math.max(0, 0.08 + 0.92 * (-0.45 * nx + 0.6 * ny + 0.66 * nz)) * 6) | 0);
          }
          g.clearRect(0, 0, W, H);
          const shades = SHADES[document.documentElement.dataset.theme ?? 'dark'],
            words = (this.words ||= text(name)),
            shift = still ? 0 : (s * 2) | 0;
          for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols;) {
              const shade = light[r * cols + c],
                from = c;
              let run = '';
              while (c < cols && light[r * cols + c] === shade) {
                run += words[(r * cols + c + r * 7 + shift) % words.length];
                c++;
              }
              if (shade < 0) continue;
              g.fillStyle = shades[shade];
              g.fillText(run, from * cw, r * ch);
            }
          }
        };
        const kick = () => {
          if (!raf && depth.length) raf = requestAnimationFrame(draw);
        };
        const size = () => {
          W = this.clientWidth;
          H = this.clientHeight;
          if (!W) return;
          const q = Math.min(devicePixelRatio, 2),
            px = W < 420 ? 8 : 11;
          canvas.width = W * q;
          canvas.height = H * q;
          g.setTransform(q, 0, 0, q, 0, 0);
          g.font = `500 ${px}px "Geist Mono"`;
          g.textBaseline = 'top';
          cw = g.measureText('0'.repeat(50)).width / 50;
          ch = px * 1.2;
          cols = Math.ceil(W / cw);
          rows = Math.ceil(H / ch);
          depth = new Float32Array(cols * rows);
          light = new Int8Array(cols * rows);
          last = 0;
          kick();
        };
        const look = (e: PointerEvent) => {
          tx = (e.clientX / innerWidth) * 2 - 1;
          ty = (e.clientY / innerHeight) * 2 - 1;
        };
        const resized = new ResizeObserver(size),
          shown = new IntersectionObserver(([e]) => {
            seen = e.isIntersecting;
            if (seen) kick();
          });
        resized.observe(this);
        shown.observe(this);
        if (!still) addEventListener('pointermove', look, { passive: true });
        this.stop = () => {
          resized.disconnect();
          shown.disconnect();
          cancelAnimationFrame(raf);
          seen = false;
          removeEventListener('pointermove', look);
        };
      }
      disconnectedCallback() {
        this.stop();
      }
    },
  );
  measure();
}
