// Sinh THIRD_PARTY_LICENSES.md từ các gói runtime được đóng gói vào ứng dụng (kể cả phụ thuộc bắc cầu).
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const roots = ['react', 'react-dom', 'zustand', '@dnd-kit/core', '@dnd-kit/sortable', '@dnd-kit/utilities', 'sql.js', 'exceljs', 'papaparse', 'yazl', 'yauzl'];
const seen = new Map();
function pkgDir(name, from) {
  let dir = from;
  while (true) {
    const p = path.join(dir, 'node_modules', name);
    if (fs.existsSync(path.join(p, 'package.json'))) return p;
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}
function walk(name, from) {
  const d = pkgDir(name, from);
  if (!d || seen.has(d)) return;
  const pj = JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8'));
  const lf = fs.readdirSync(d).find((f) => /^(licen[cs]e|copying)(\.|$)/i.test(f));
  seen.set(d, { name: pj.name, version: pj.version, license: typeof pj.license === 'string' ? pj.license : (pj.license?.type ?? (pj.name === 'buffers' ? 'Không khai báo (tác giả James Halliday; phụ thuộc gián tiếp của exceljs→unzipper)' : 'UNKNOWN')), text: lf ? fs.readFileSync(path.join(d, lf), 'utf8').trim() : '' });
  for (const dep of Object.keys(pj.dependencies ?? {})) walk(dep, d);
}
for (const r of roots) walk(r, root);
const list = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
const ev = JSON.parse(fs.readFileSync(path.join(root, 'node_modules/electron/package.json'), 'utf8')).version;
let out = `# Giấy phép phần mềm bên thứ ba — KIMCHI EVENT AUDIO PRO\n\nTệp này được sinh tự động bởi \`scripts/gen-licenses.mjs\`. Nhạc mặc định trong resources/library do KIMCHI MEDIA cung cấp; quyền sử dụng/phân phối thuộc KIMCHI MEDIA.\n\n`;
out += `## Tóm tắt\n\n| Thành phần | Phiên bản | Giấy phép |\n|---|---|---|\n`;
out += `| Electron (gồm Chromium, Node.js) | ${ev} | MIT (Chromium: BSD & nhiều giấy phép khác — xem LICENSES.chromium.html trong thư mục cài đặt) |\n`;
out += `| FFmpeg (bản LGPL, tiến trình riêng) | xem resources/ffmpeg/SOURCE.txt | LGPL-2.1-or-later |\n| LAME (libmp3lame, chỉ trên macOS, liên kết tĩnh vào FFmpeg) | 3.100 | LGPL-2.0-or-later |\n| Hiệu ứng âm thanh tích hợp (resources/sfx) | — | CC0 (tự tổng hợp bởi scripts/gen-sfx.mjs) |\n| Nhạc mặc định (resources/library, 10 bài Cổ điển) | — | Do KIMCHI MEDIA cung cấp và chịu trách nhiệm về quyền phân phối |\n`;
for (const p of list) out += `| ${p.name} | ${p.version} | ${p.license} |\n`;
out += `\n## FFmpeg / LAME\n\nỨng dụng gọi FFmpeg như một chương trình độc lập (không liên kết thư viện vào mã ứng dụng). Bản FFmpeg đi kèm được build với cấu hình LGPL (không có \`--enable-gpl\`, không có \`--enable-nonfree\`); quy trình CI kiểm tra điều này trước khi đóng gói. Mã nguồn và cấu hình build tương ứng: https://ffmpeg.org/download.html, https://github.com/BtbN/FFmpeg-Builds (Windows), \`scripts/build-ffmpeg-mac.sh\` (macOS). Văn bản giấy phép LGPL đi kèm trong thư mục \`ffmpeg\` của bộ cài. Người dùng có quyền thay thế tệp ffmpeg bằng bản khác (Cài đặt → Lưu trữ → đường dẫn FFmpeg).\n\n## Văn bản giấy phép đầy đủ\n`;
for (const p of list) out += `\n### ${p.name}@${p.version} (${p.license})\n\n${p.text ? '```\n' + p.text + '\n```' : '_(gói không kèm tệp LICENSE; giấy phép theo package.json: ' + p.license + ')_'}\n`;
fs.writeFileSync(path.join(root, 'THIRD_PARTY_LICENSES.md'), out);
console.log(list.length, 'packages');
const bad = list.filter((p) => !/MIT|ISC|BSD|Apache|0BSD|Unlicense|CC0|BlueOak|Python|Zlib|W3C/i.test(p.license));
console.log('non-permissive/unknown:', bad.map((p) => `${p.name}:${p.license}`).join(', ') || 'none');
