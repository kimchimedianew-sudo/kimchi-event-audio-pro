// Builds main + preload with esbuild and the renderer with Vite into dist/.
import { build } from 'esbuild';
import { build as viteBuild } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const prod = process.argv.includes('--prod');
fs.rmSync(path.join(root, 'dist'), { recursive: true, force: true });

const common = { bundle: true, platform: 'node', target: 'node22', sourcemap: !prod, minify: prod, external: ['electron'], logLevel: 'warning' };
await build({ ...common, entryPoints: [path.join(root, 'src/main/main.ts')], outfile: path.join(root, 'dist/main/main.js'), format: 'cjs' });
await build({ ...common, entryPoints: [path.join(root, 'src/preload/preload.ts')], outfile: path.join(root, 'dist/preload/preload.js'), format: 'cjs' });
fs.copyFileSync(path.join(root, 'node_modules/sql.js/dist/sql-wasm.wasm'), path.join(root, 'dist/main/sql-wasm.wasm'));
await viteBuild({ configFile: path.join(root, 'vite.config.mjs'), logLevel: 'warn' });
console.log('build ok');
