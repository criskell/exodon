import { build, context } from 'esbuild';

const options = {
  entryPoints: ['src/main.ts'],
  outfile: process.env.OUT || 'app.js',
  bundle: true,
  format: 'iife',
  target: 'esnext',
  charset: 'utf8',
  legalComments: 'none',
  jsx: 'automatic',
  logLevel: 'warning',
};

if (process.argv.includes('--watch')) await (await context(options)).watch();
else await build(options);
