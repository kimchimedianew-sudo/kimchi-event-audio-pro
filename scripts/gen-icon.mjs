// Renders build/icon.svg into icon.png (1024) and icon.ico for electron-builder.
import { Resvg } from '@resvg/resvg-js';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const root = path.resolve(import.meta.dirname, '..');
const svg = fs.readFileSync(path.join(root, 'build/icon.svg'));
for (const size of [1024, 512, 256]) {
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
  fs.writeFileSync(path.join(root, `build/icon${size === 1024 ? '' : '-' + size}.png`), png);
}
try {
  execFileSync('convert', [path.join(root, 'build/icon-256.png'), '-define', 'icon:auto-resize=256,128,64,48,32,16', path.join(root, 'build/icon.ico')]);
} catch (e) {
  console.warn('ImageMagick not available; icon.ico not regenerated');
}
console.log('icons ok');
