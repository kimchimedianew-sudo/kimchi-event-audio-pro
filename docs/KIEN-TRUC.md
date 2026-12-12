# Kiến trúc — KIMCHI EVENT AUDIO PRO

## Tổng quan

```
┌──────────────── Electron main process (Node) ────────────────┐
│ main.ts      cửa sổ, menu, khóa 1 phiên, chống Sleep, thoát an toàn│
│ db.ts        sql.js (SQLite WASM) + ghi nguyên tử, migration     │
│ store.ts     nghiệp vụ: danh mục, bài, dự án, cue, soundboard…  │
│ ffmpeg.ts    gọi FFmpeg/FFprobe như tiến trình riêng (ưu tiên thấp)│
│ jobs.ts      hàng đợi chuyển đổi tuần tự                         │
│ sheet.ts     Excel/CSV · pack.ts gói .keapack · backup.ts        │
│ preshow.ts   kiểm tra trước sự kiện · protocol.ts kea://media    │
│ api-impl.ts  hiện thực KeaApi (src/shared/api.ts)                │
└───────────────▲─────────────── IPC 'kea:invoke' / 'kea:event' ──┘
                │  preload.ts (contextBridge, sandbox, không Node trong UI)
┌───────────────┴──────── Renderer (React 19 + zustand) ──────────┐
│ audio/engine.ts  Web Audio: Program context + Preview context    │
│ controller.ts    logic vận hành (GO, next, fade, panic, ducking) │
│ store.ts         trạng thái UI · views/* các màn hình            │
└──────────────────────────────────────────────────────────────────┘
```

## Lựa chọn công nghệ

- **Electron + React + TypeScript**, bundle bằng esbuild (main/preload) và Vite (renderer).
- **sql.js (SQLite biên dịch WASM)** thay cho better-sqlite3: không cần build native cho từng hệ điều hành/kiến trúc → giảm rủi ro khi đóng gói mac arm64/x64 và Windows. CSDL nằm trong RAM, ghi ra đĩa sau 250 ms kể từ thay đổi cuối (ghi file tạm → fsync → đổi tên; giữ bản `.prev`). Nếu file chính hỏng, tự mở bản `.prev`.
- **FFmpeg** chạy như chương trình riêng (không liên kết thư viện) với độ ưu tiên thấp, nên chuyển đổi không làm giật nhạc; đồng thời đáp ứng LGPL.
- Không có mã mạng: tắt mọi kết nối nền của Chromium (component update, background networking, domain reliability), không có tự cập nhật.

## Động cơ âm thanh

```
Deck A: [player1|player2] → gain tiết mục → gain fade ─┐
Deck B: [player1|player2] → gain → fade → duck ─────────┼→ master → guard → mute → Program device (setSinkId)
Soundboard: AudioBuffer voices → gain ─────────────────┘                └→ analyser L/R (đồng hồ mức)
Preview: AudioContext riêng → Preview device (bị chặn nếu trùng thiết bị/nhóm với Program)
```

- Mỗi deck có 2 phần tử phát để **crossfade** và chuyển bài liền mạch.
- File được phục vụ qua giao thức riêng `kea://media/…` có hỗ trợ HTTP Range (tua nhanh với file lớn).
- Vòng lặp 40 ms xử lý điểm ra, fade tự động, cảnh báo sắp hết, nạp trước bài tiếp theo. `backgroundThrottling: false` để không bị chậm khi cửa sổ bị che.
- **Guard**: khi thiết bị Program biến mất, đường ra bị tắt tiếng ngay (không tự đổi sang loa laptop).

## Dữ liệu

Bảng: `settings`, `categories`, `tracks`, `track_categories`, `projects`, `cues` (gồm cue_points JSON), `sb_pages`, `sb_pads`, `history`, `file_versions` (phục vụ Hoàn tác xử lý âm thanh), `media_cache` (dạng sóng, độ dài, LUFS). Phiên bản lược đồ quản lý bằng `PRAGMA user_version`.

## An toàn vận hành

- Cờ `running` trong CSDL phát hiện tắt đột ngột; trạng thái phát được lưu mỗi giây → thanh phục hồi (không tự phát).
- Thoát: renderer được hỏi trước (nếu đang phát thì xác nhận), CSDL chỉ đóng ở `will-quit` sau lần ghi cuối.
- Không xóa/thay/đổi tên file đang phát; không cho phục hồi sao lưu khi đang phát.
- Show Mode dùng `powerSaveBlocker` (chỉ khi người dùng cho phép).

## Thư mục mã nguồn

```
src/shared     kiểu dữ liệu, mặc định, hợp đồng API
src/main       tiến trình chính
src/preload    cầu nối an toàn
src/renderer   giao diện + engine âm thanh
resources/sfx  hiệu ứng tự tổng hợp (CC0)
build/         logo, icon
scripts/       build, sinh icon/sfx/giấy phép, tải/build FFmpeg
tests/unit     vitest · tests/e2e  Playwright điều khiển Electron
.github/workflows/build.yml   CI build bộ cài
```
