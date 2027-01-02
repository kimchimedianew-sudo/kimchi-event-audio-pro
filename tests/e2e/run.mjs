// End-to-end test: launches the real Electron app (built into dist/) and drives the UI with Playwright.
// Linux CI: run under a virtual display, e.g.  xvfb-run -a node tests/e2e/run.mjs
import { _electron } from 'playwright';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const SHOTS = path.join(ROOT, 'tests', 'e2e', 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kea-e2e-'));
const FX = fs.mkdtempSync(path.join(os.tmpdir(), 'kea-e2e-fx-'));
const electronPath = require('electron');

// ---------- fixtures generated with FFmpeg signal generators (no third-party audio)
const ff = (args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
const F = {
  a: path.join(FX, 'Nhạc đón đại biểu.mp3'),
  b: path.join(FX, 'Trao hoa.wav'),
  c: path.join(FX, 'Nhạc nền tiệc.flac'),
  v: path.join(FX, 'Video văn nghệ.mp4'),
};
ff(['-f', 'lavfi', '-i', 'sine=f=440:d=40', '-ac', '2', '-ar', '48000', '-c:a', 'libmp3lame', '-b:a', '192k', F.a]);
ff(['-f', 'lavfi', '-i', 'sine=f=660:d=25', '-ac', '2', '-c:a', 'pcm_s16le', F.b]);
ff(['-f', 'lavfi', '-i', 'sine=f=330:d=60', '-ac', '2', '-c:a', 'flac', F.c]);
ff(['-f', 'lavfi', '-i', 'testsrc=d=6:s=160x120:r=25', '-f', 'lavfi', '-i', 'sine=f=550:d=6', '-shortest', '-c:v', 'mpeg4', '-c:a', 'aac', F.v]);

const results = [];
let app;
let win;

async function launch() {
  // KEA_APP_EXE=<path to packaged app executable> tests the installed/packaged build instead of dist/
  const packaged = process.env.KEA_APP_EXE;
  app = await _electron.launch({
    executablePath: packaged || electronPath, args: packaged ? ['--no-sandbox'] : [ROOT, '--no-sandbox'], cwd: ROOT,
    env: { ...process.env, KEA_DATA_DIR: DATA },
  });
  win = await app.firstWindow();
  win.on('pageerror', (e) => console.log('  [pageerror]', e.message));
  await win.waitForSelector('.sidebar', { timeout: 30000 });
  // Same window size on every CI machine (macOS runners have small screens, which makes drag tests auto-scroll).
  await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.unmaximize(); w.setSize(1440, 900); });
  await sleep(300);
}
const S = () => win.evaluate(() => {
  const s = window.__kea.state();
  const e = s.engine.getSnapshot();
  return {
    view: s.view, projectId: s.projectId, showMode: s.showMode, sel: s.selectedCueIds, armed: s.armedCueId,
    cues: s.cues.map((c) => ({ id: c.id, title: c.title, status: c.status, deck: c.deck, needs: c.needs_conversion, file: c.file_path })),
    A: { status: e.A.status, pos: e.A.position, key: e.A.item?.key ?? null, fading: e.A.fading },
    B: { status: e.B.status, pos: e.B.position, key: e.B.item?.key ?? null },
    pads: e.pads, ducking: e.ducking, duckGain: s.engine.B.duck.gain.value,
  };
});
const invoke = (method, ...args) => win.evaluate(([m, a]) => window.kea.invoke(m, a), [method, args]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 15000, label = 'condition') {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error('timeout waiting for ' + label);
    await sleep(150);
  }
}
async function step(name, fn) {
  try {
    await fn();
    results.push([name, 'PASS']);
    console.log('PASS', name);
  } catch (e) {
    results.push([name, 'FAIL', e.message]);
    console.log('FAIL', name, '\n   ', e.message);
    await win?.screenshot({ path: path.join(SHOTS, 'fail-' + name.replace(/\W+/g, '_').slice(0, 50) + '.png') }).catch(() => {});
  }
}
const shot = (n) => win.screenshot({ path: path.join(SHOTS, n + '.png') });

await launch();

await step('Khởi động: giao diện tiếng Việt, không tự phát nhạc', async () => {
  await win.getByText('Thư viện nhạc').first().waitFor();
  const s = await S();
  assert.notEqual(s.A.status, 'playing');
  assert.notEqual(s.B.status, 'playing');
  await shot('01-home');
});

await step('Tạo dự án sự kiện qua giao diện', async () => {
  await win.click('[data-testid=nav-projects]');
  await win.click('[data-testid=new-project]');
  await win.fill('[data-testid=project-name]', 'FUKANG YEAR END PARTY 2026');
  await win.click('[data-testid=save-project]');
  await waitFor(async () => (await S()).view === 'cues', 5000, 'cue view');
  assert.ok((await S()).projectId);
});

await step('Thêm nhiều file (âm thanh + video), video tự chuyển sang MP3', async () => {
  const pid = (await S()).projectId;
  const r = await invoke('addCuesFromFiles', pid, [F.a, F.b, F.v, F.c], null);
  assert.equal(r.items.length, 4);
  await win.evaluate(() => window.__kea.refreshCues());
  await waitFor(async () => {
    await win.evaluate(() => window.__kea.refreshCues());
    return (await S()).cues.every((c) => !c.needs);
  }, 30000, 'video conversion');
  const stt = await win.$$eval('.cue-row .stt', (els) => els.map((e) => e.textContent.replace('▸', '').trim()));
  assert.deepEqual(stt, ['01', '02', '03', '04']);
  const s = await S();
  assert.ok(s.cues[2].file.endsWith('.mp3'), 'video converted to mp3');
  await shot('02-cue-list');
});

await step('Chọn một dòng KHÔNG phát nhạc', async () => {
  await win.click('.cue-row:nth-child(2) td.stt');
  await sleep(600);
  const s = await S();
  assert.equal(s.sel.length, 1);
  assert.notEqual(s.A.status, 'playing');
});

await step('Enter phát tiết mục đang chọn; đồng hồ chạy', async () => {
  await win.keyboard.press('Enter');
  await waitFor(async () => (await S()).A.status === 'playing', 5000, 'playing');
  const p1 = (await S()).A.pos;
  await sleep(1500);
  const s = await S();
  assert.ok(s.A.pos > p1 + 0.8, `position advanced (${p1} -> ${s.A.pos})`);
  assert.equal(s.A.key, 'cue:' + s.cues[1].id);
  assert.equal(s.cues[1].status, 'played', 'auto-marked played');
  await shot('03-playing');
});

await step('Space: Pause / Resume', async () => {
  await win.keyboard.press('Space');
  await waitFor(async () => (await S()).A.status === 'paused', 3000, 'paused');
  await sleep(200); // 30 ms anti-click ramp before the element really pauses
  const p = (await S()).A.pos;
  await sleep(700);
  assert.ok(Math.abs((await S()).A.pos - p) < 0.05, 'position frozen while paused');
  await win.keyboard.press('Space');
  await waitFor(async () => (await S()).A.status === 'playing', 3000, 'resumed');
});

await step('Phím tắt không kích hoạt khi đang gõ ô tìm kiếm', async () => {
  await win.click('[data-testid=cue-search]');
  await win.keyboard.type('a b');
  await sleep(300);
  assert.equal((await S()).A.status, 'playing');
  await win.fill('[data-testid=cue-search]', '');
  await win.click('h2');
});

await step('Deck B nhạc nền + tự giảm âm lượng (ducking) khi Deck A phát', async () => {
  const s0 = await S();
  await invoke('updateCue', s0.cues[3].id, { deck: 'B' });
  await win.evaluate(() => window.__kea.refreshCues());
  await win.click('[data-testid=play-b]');
  await waitFor(async () => (await S()).B.status === 'playing', 5000, 'B playing');
  await sleep(1200);
  const s = await S();
  assert.equal(s.A.status, 'playing');
  assert.ok(s.ducking, 'ducking active');
  assert.ok(s.duckGain < 0.5, 'deck B gain reduced: ' + s.duckGain);
});

await step('F8 Fade Out dừng Deck A sau thời gian fade; nhạc nền được khôi phục', async () => {
  await win.keyboard.press('F8');
  await waitFor(async () => (await S()).A.fading === 'out', 2000, 'fading');
  await waitFor(async () => (await S()).A.status === 'ready', 6000, 'stopped after fade');
  await sleep(1800);
  const s = await S();
  assert.ok(!s.ducking);
  assert.ok(s.duckGain > 0.9, 'deck B restored: ' + s.duckGain);
});

await step('Soundboard: bấm nút hiệu ứng có sẵn (Drum Roll)', async () => {
  await win.click('[data-testid=nav-soundboard]');
  await win.click('[data-testid=pad-2]');
  await waitFor(async () => (await S()).pads.length > 0, 4000, 'pad playing');
  await shot('04-soundboard');
});

await step('PANIC STOP dừng toàn bộ âm thanh', async () => {
  await win.click('[data-testid=panic]');
  await sleep(400);
  const s = await S();
  assert.notEqual(s.A.status, 'playing');
  assert.notEqual(s.B.status, 'playing');
  assert.equal(s.pads.length, 0);
});

await step('Kéo thả sắp xếp tiết mục, STT tự cập nhật', async () => {
  await win.click('[data-testid=nav-cues]');
  const before = (await S()).cues.map((c) => c.id);
  const h1 = await win.$('.cue-row:nth-child(1) td.handle');
  const h3 = await win.$('.cue-row:nth-child(3) td.handle');
  const b1 = await h1.boundingBox();
  const b3 = await h3.boundingBox();
  console.log('   drag diag', JSON.stringify({ vp: await win.evaluate(() => [innerWidth, innerHeight]), b1, b3 }));
  await win.mouse.move(b1.x + b1.width / 2, b1.y + b1.height / 2);
  await win.mouse.down();
  for (let i = 1; i <= 12; i++) await win.mouse.move(b1.x + b1.width / 2, b1.y + b1.height / 2 + ((b3.y + b3.height / 2) - (b1.y + b1.height / 2)) * (i / 12), { steps: 2 });
  await win.mouse.up();
  await sleep(800);
  const after = (await S()).cues.map((c) => c.id);
  assert.notDeepEqual(after, before, 'order changed');
  assert.equal(after[2], before[0], 'first row moved to position 3');
  const stt = await win.$$eval('.cue-row .stt', (els) => els.map((e) => e.textContent.replace('▸', '').trim()));
  assert.deepEqual(stt, ['01', '02', '03', '04']);
});

await step('Đổi tên hiển thị tiết mục (không đổi file)', async () => {
  const s0 = await S();
  const input = await win.$('.cue-row:nth-child(1) input.cell-input.bold');
  await input.fill('Nhạc mời đại biểu lên sân khấu');
  await input.press('Enter');
  await sleep(400);
  const cues = await invoke('listCues', s0.projectId);
  assert.equal(cues[0].title, 'Nhạc mời đại biểu lên sân khấu');
  assert.equal(cues[0].file_path, s0.cues[0].file);
});

await step('Thiết lập Cue: điểm vào/ra, fade, cue point, lưu', async () => {
  const s0 = await S();
  const id = s0.cues[0].id;
  await win.click(`[data-testid=edit-cue-${id}]`);
  await win.waitForSelector('[data-testid=cue-title]');
  await shot('05-cue-editor');
  await win.click('[data-testid=cue-save]');
  await invoke('updateCue', id, { start_at: 2, end_at: 6, fade_out: 1, cue_points: [{ time: 3, label: 'Điệp khúc' }] });
  await win.evaluate(() => window.__kea.refreshCues());
  await win.click(`[data-testid=play-cue-${id}]`);
  await waitFor(async () => (await S()).A.status === 'playing', 4000, 'playing');
  assert.ok((await S()).A.pos >= 1.9, 'starts at in-point');
  await waitFor(async () => (await S()).A.status === 'ready', 8000, 'stops at out-point (Manual mode)');
  const s = await S();
  assert.ok(s.A.pos <= 2.2, 'rewound to in-point after stop');
});

await step('Show Mode khóa chỉnh sửa', async () => {
  await win.click('[data-testid=show-mode]');
  await waitFor(async () => (await S()).showMode, 2000, 'show mode');
  assert.equal(await win.$('[data-testid=add-files]'), null, 'add files hidden');
  assert.equal(await win.$('.cue-row input.cell-input'), null, 'inline editing disabled');
  assert.equal(await win.$('[data-testid=nav-settings]'), null, 'settings hidden');
  await shot('06-show-mode');
  await win.click('[data-testid=show-mode]');
  await win.click('[data-testid=confirm-ok]');
  await waitFor(async () => !(await S()).showMode, 2000, 'show mode off');
});

await step('Kiểm tra trước show (Pre-show check)', async () => {
  await win.click('[data-testid=nav-preshow]');
  await win.click('[data-testid=run-preshow]');
  await win.waitForSelector('[data-testid=preshow-overall]', { timeout: 30000 });
  await waitFor(async () => (await win.$$('.check-item')).length > 5, 30000, 'file checks');
  await shot('07-preshow');
});

await step('Thư viện, chuyển đổi, cài đặt, lịch sử hiển thị được', async () => {
  await invoke('importTracks', [F.a, F.c], [1], 'traditional');
  await win.evaluate(() => window.__kea.refreshLibrary());
  for (const v of ['library', 'convert', 'settings', 'history']) {
    await win.click(`[data-testid=nav-${v}]`);
    await sleep(500);
    await shot('08-' + v);
  }
  const rows = await win.$$eval('.table tbody tr', (r) => r.length);
  assert.ok(rows >= 3, 'history has rows');
});

await step('Thư viện mặc định: 11 bài Cổ điển + 12 bài Hiện đại có sẵn, yêu thích', async () => {
  await win.click('[data-testid=nav-library]');
  await win.click('[data-testid=group-tab-traditional]');
  await sleep(300);
  const tracks = await win.evaluate(() => window.__kea.state().tracks.map((t) => ({ id: t.id, source: t.source, group: t.style_group, title: t.title, missing: t.file_missing })));
  const builtin = tracks.filter((t) => t.source === 'builtin');
  assert.equal(builtin.length, 23, 'built-in tracks');
  assert.ok(builtin.every((t) => !t.missing), 'files present');
  const classic = builtin.filter((t) => t.group === 'traditional');
  const modern = builtin.filter((t) => t.group === 'modern');
  assert.equal(classic.length, 11, 'classic tracks');
  assert.equal(modern.length, 12, 'modern tracks');
  assert.ok(classic.every((t) => / – Cổ điển \d\d$/.test(t.title)) && modern.every((t) => / – Hiện đại \d\d$/.test(t.title)), 'display names');
  const shown = await win.$$eval('tr[data-testid^=track-]', (r) => r.length);
  assert.ok(shown >= 11, 'classic tab lists the tracks');
  await shot('10-library-classic');
  await win.click('[data-testid=group-tab-modern]');
  await win.locator(`tr[data-testid=track-${modern[0].id}]`).waitFor({ timeout: 3000 });
  assert.equal(await win.locator(`tr[data-testid=track-${classic[0].id}]`).count(), 0, 'modern tab hides classic tracks');
  await win.click('[data-testid=group-tab-all]');
  await win.click(`[data-testid=fav-${builtin[0].id}]`);
  await waitFor(async () => win.evaluate((id) => window.__kea.state().tracks.find((t) => t.id === id).favorite === 1, builtin[0].id), 3000, 'favorite');
  assert.notEqual((await S()).A.status, 'playing');
});

let tplProject = null;
await step('Tạo dự án mới từ bộ nhạc mẫu', async () => {
  await win.click('[data-testid=nav-projects]');
  await win.click('[data-testid=new-project]');
  await win.fill('[data-testid=project-name]', 'HỘI NGHỊ KHÁCH HÀNG 2027');
  const val = await win.$eval('[data-testid=project-template]', (sel) => [...sel.options].find((o) => o.text.includes('hội nghị'))?.value);
  assert.ok(val, 'conference template offered');
  await win.selectOption('[data-testid=project-template]', val);
  await win.click('[data-testid=save-project]');
  await waitFor(async () => (await S()).view === 'cues' && (await S()).cues.length === 6, 5000, 'template applied');
  const cues = await win.evaluate(() => window.__kea.state().cues);
  assert.ok(cues.every((c) => c.track_uid && c.file_path), 'linked to the library');
  tplProject = (await S()).projectId;
  assert.notEqual((await S()).A.status, 'playing');
});

await step('Thêm nhạc từ thư viện: chọn nhiều, thêm cuối, chèn, kéo thả — không tự phát', async () => {
  await win.click('[data-testid=add-from-library]');
  await win.waitForSelector('[data-testid=lib-picker]');
  const ids = await win.$$eval('[data-testid^=lp-track-]', (r) => r.map((x) => Number(x.dataset.testid.slice(9))));
  await win.click(`[data-testid=lp-track-${ids[0]}]`);
  await win.click(`[data-testid=lp-track-${ids[1]}]`);
  await win.click('[data-testid=lp-add-end]');
  await waitFor(async () => (await S()).cues.length === 8, 3000, 'added to end');
  // insert after the first row
  const first = (await S()).cues[0].id;
  await win.click(`tr[data-cue-id="${first}"] td.stt`);
  await win.click(`[data-testid=lp-track-${ids[2]}]`);
  await win.click('[data-testid=lp-insert]');
  await waitFor(async () => (await S()).cues.length === 9, 3000, 'inserted');
  let cues = await win.evaluate(() => window.__kea.state().cues);
  const t2 = await win.evaluate((id) => window.__kea.state().tracks.find((t) => t.id === id).uid, ids[2]);
  assert.equal(cues[1].track_uid, t2, 'inserted after the selected row');
  // drag a track from the panel onto the 3rd row
  const target = cues[2].id;
  await win.dragAndDrop(`[data-testid=lp-track-${ids[3]}]`, `tr[data-cue-id="${target}"] td.stt`);
  await waitFor(async () => (await S()).cues.length === 10, 3000, 'dropped');
  cues = await win.evaluate(() => window.__kea.state().cues);
  const t3 = await win.evaluate((id) => window.__kea.state().tracks.find((t) => t.id === id).uid, ids[3]);
  assert.equal(cues[3].track_uid, t3, 'dropped after the target row');
  const stt = await win.$$eval('.cue-row .stt', (els) => els.map((e) => e.textContent.replace('▸', '').trim()));
  assert.equal(stt.join(','), '01,02,03,04,05,06,07,08,09,10');
  const s = await S();
  assert.notEqual(s.A.status, 'playing');
  assert.notEqual(s.B.status, 'playing');
  await shot('11-add-from-library');
});

await step('Bộ nhạc mẫu: lưu từ dự án và mở trình quản lý', async () => {
  const tp = await invoke('templateFromProject', tplProject, 'Bộ nhạc thử nghiệm E2E');
  assert.equal(tp.items.length, 10);
  await win.click('[data-testid=add-from-library]'); // close panel
  await win.selectOption('[data-testid=apply-template]', 'manage');
  await win.waitForSelector('[data-testid=tpl-items]');
  await shot('12-templates');
  await win.keyboard.press('Escape');
  // back to the main test project
  await win.click('[data-testid=nav-projects]');
  await win.locator('tr', { hasText: 'FUKANG YEAR END PARTY 2026' }).getByRole('button', { name: 'Mở' }).click();
  await waitFor(async () => (await S()).cues.length === 4, 5000, 'original project reopened');
});

await step('Nhạc nghi thức: 2 mục Cổ điển/Hiện đại, ô lớn bấm là phát, bấm lại không dừng', async () => {
  await win.click('[data-testid=nav-ritual]');
  await win.locator('[data-testid=ritual-group-traditional]').waitFor({ timeout: 3000 });
  assert.equal(await win.locator('[data-testid=ritual-grid]').count(), 0, 'no tiles before a section is chosen');
  assert.notEqual((await S()).A.status, 'playing', 'opening the view plays nothing');
  await win.click('[data-testid=ritual-group-traditional]');
  const tiles = await win.$$eval('[data-testid^=ritual-tile-]', (r) => r.map((x) => Number(x.dataset.testid.slice(12))));
  const state = await win.evaluate(() => window.__kea.state().tracks.map((t) => ({ id: t.id, g: t.style_group })));
  assert.equal(tiles.length, state.filter((x) => x.g === 'traditional').length, 'one tile per classic track');
  assert.ok(tiles.length >= 11, 'classic tiles');
  const builtinIds = await win.evaluate(() => window.__kea.state().tracks.filter((t) => t.source === 'builtin' && t.style_group === 'traditional').map((t) => t.id));
  const [t1, t2] = tiles.filter((id) => builtinIds.includes(id));
  await win.click(`[data-testid=ritual-tile-${t1}]`);
  await waitFor(async () => { const a = (await S()).A; return a.status === 'playing' && a.key === 'track:' + t1; }, 5000, 'tile plays on Deck A');
  await sleep(1200);
  const p1 = (await S()).A.pos;
  await win.click(`[data-testid=ritual-tile-${t1}]`); // clicking the playing tile again must not stop or restart it
  await sleep(600);
  const s1 = await S();
  assert.equal(s1.A.status, 'playing');
  assert.equal(s1.A.key, 'track:' + t1);
  assert.ok(s1.A.pos > p1, `kept playing (${p1} -> ${s1.A.pos})`);
  await shot('13-ceremony-tiles');
  await win.click(`[data-testid=ritual-tile-${t2}]`);
  await waitFor(async () => { const a = (await S()).A; return a.status === 'playing' && a.key === 'track:' + t2; }, 8000, 'switches to the second tile');
  await win.click('[data-testid=ritual-group-modern]');
  const modernTiles = await win.$$eval('[data-testid^=ritual-tile-]', (r) => r.length);
  assert.equal(modernTiles, state.filter((x) => x.g === 'modern').length, 'modern tiles');
  assert.ok(modernTiles >= 12);
  await win.click('[data-testid=ritual-fade]');
  await waitFor(async () => (await S()).A.status !== 'playing', 15000, 'fade out stops');
});

await step('Chuyển ngôn ngữ sang tiếng Anh', async () => {
  await win.click('button[title=Language]');
  await win.getByText('Music library').first().waitFor({ timeout: 3000 });
  await win.click('button[title=Language]');
  await win.getByText('Thư viện nhạc').first().waitFor({ timeout: 3000 });
});

await step('Đóng phần mềm khi đang phát phải hỏi xác nhận', async () => {
  await win.click('[data-testid=nav-cues]');
  const s = await S();
  await win.click(`[data-testid=play-cue-${s.cues[1].id}]`);
  await waitFor(async () => (await S()).A.status === 'playing', 4000, 'playing');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await win.getByText('Đang phát nhạc!').waitFor({ timeout: 3000 });
  await win.click('.modal-foot .btn:not(.danger)'); // cancel
  assert.equal((await S()).A.status, 'playing', 'still playing after cancel');
});

await step('Khôi phục sau sự cố: danh sách phục hồi, KHÔNG tự phát', async () => {
  await sleep(4000); // recovery snapshot is written every second
  const before = await S();
  console.log('   before kill', new Date().toISOString(), before.A);
  const proc = app.process();
  const exited = new Promise((r) => (proc.exitCode !== null ? r() : proc.once('exit', r)));
  if (process.platform === 'win32') {
    // Simulate a crash of the whole app (main + helper processes), as Task Manager "End task" does.
    try { execFileSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { proc.kill('SIGKILL'); }
  } else proc.kill('SIGKILL');
  await Promise.race([exited, sleep(10000)]);
  await sleep(1500);
  for (let attempt = 1; ; attempt++) {
    try { await launch(); break; } catch (e) {
      if (attempt >= 3) throw e;
      console.log('   relaunch retry', attempt, e.message.split('\n')[0]);
      await sleep(3000);
    }
  }
  await win.waitForSelector('.banner.warn', { timeout: 10000 });
  await sleep(1500);
  let s = await S();
  assert.notEqual(s.A.status, 'playing');
  assert.equal(s.cues.length, 4);
  await shot('09-recovery');
  await win.click('.banner.warn .btn:not(.ghost)');
  await waitFor(async () => (await S()).A.status === 'ready', 5000, 'prepared');
  await sleep(800);
  s = await S();
  assert.equal(s.A.status, 'ready', 'prepared but not playing');
  const rec = await win.evaluate(() => window.__kea.state().info.recovery);
  assert.ok(rec.position >= 2 && Math.abs(s.A.pos - rec.position) < 0.6, `at previous position (saved ${JSON.stringify(rec)}, now ${s.A.pos})`);
});

await Promise.race([app.close().catch(() => {}), sleep(15000)]);
try { app.process().kill('SIGKILL'); } catch {}
const failed = results.filter((r) => r[1] === 'FAIL');
console.log(`\n${results.length - failed.length}/${results.length} kịch bản đạt`);
fs.writeFileSync(path.join(SHOTS, '..', 'last-result.json'), JSON.stringify({ date: new Date().toISOString(), results }, null, 2));
process.exit(failed.length ? 1 : 0);
