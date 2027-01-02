# Build, đóng gói và quản lý phiên bản

## 1. Môi trường phát triển

- Node.js 22 LTS trở lên, npm.
- FFmpeg trên PATH để chạy kiểm thử khi phát triển (bản đi kèm bộ cài do CI chuẩn bị — xem mục 4).

```bash
npm ci               # cài phụ thuộc (đúng phiên bản trong package-lock.json)
npm run build        # build main/preload (esbuild) + giao diện (Vite) vào dist/
npm start            # chạy ứng dụng
npm run typecheck    # kiểm tra kiểu TypeScript
npm test             # 18 kiểm thử đơn vị (vitest)
npm run test:e2e     # 20 kịch bản E2E điều khiển ứng dụng thật (Playwright)
npm run gen:licenses # cập nhật THIRD_PARTY_LICENSES.md
```

## 2. Tạo bộ cài — cách khuyến nghị: GitHub Actions

Không thể build bộ cài macOS hợp lệ trên Windows/Linux, nên dự án dùng `.github/workflows/build.yml` chạy trên máy ảo thật của GitHub:

| Job | Máy | Kết quả |
|---|---|---|
| test-linux | ubuntu-24.04 | typecheck, unit, E2E (xvfb) |
| mac-arm64 | macos-15 (Apple Silicon) | `KimchiEventAudioPro-<ver>-mac-arm64.dmg` |
| mac-x64 | macos-15-intel | `KimchiEventAudioPro-<ver>-mac-x64.dmg` |
| win-x64 | windows-2022 | `KimchiEventAudioPro-<ver>-win-x64.exe` |

Mỗi job bộ cài: chuẩn bị FFmpeg LGPL → chạy unit test với chính FFmpeg đó → build → đóng gói → **chạy lại 20 kịch bản E2E trên ứng dụng đã đóng gói** → tải lên Artifacts. Chỉ khi tất cả bước xanh thì file mới được coi là đã kiểm tra.

Các bước:
1. Kết nối GitHub với Claude / tạo repository **private**, đẩy mã nguồn lên nhánh `main`.
2. Vào tab **Actions** → workflow "Build & test installers" chạy tự động (hoặc bấm *Run workflow*).
3. Khi cả 4 job xanh, workflow tự đăng 3 bộ cài lên **Releases** với tên `v<version trong package.json>` (ví dụ v1.0.0). Nếu chỉ sửa lỗi nhỏ mà không đổi version, các file trong release đó được thay bằng bản mới.
4. Phiên bản mới: tăng `version` trong package.json (ví dụ 1.0.1) → đẩy lên `main` → có release mới, release cũ giữ nguyên.
5. Chỉ sửa tài liệu: thêm `[skip ci]` vào nội dung commit để không build lại.

## 3. Build thủ công trên máy thật

macOS (trên máy Mac đúng kiến trúc, hoặc `--x64` / `--arm64`):
```bash
npm ci && bash scripts/build-ffmpeg-mac.sh && npm run build:prod
CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --mac dmg --arm64 --publish never
```
Windows (PowerShell):
```powershell
npm ci; node scripts/fetch-ffmpeg.mjs win x64; npm run build:prod
npx electron-builder --win nsis --x64 --publish never
```
Kiểm thử bộ cài vừa tạo: `KEA_APP_EXE="<đường dẫn file chạy>" npm run test:e2e`.

## 4. FFmpeg (LGPL)

- Windows/Linux: `scripts/fetch-ffmpeg.mjs` tải bản LGPL của BtbN/FFmpeg-Builds, **kiểm tra** cấu hình không có `--enable-gpl`/`--enable-nonfree` và có libmp3lame, ghi `SOURCE.txt`.
- macOS: `scripts/build-ffmpeg-mac.sh` biên dịch FFmpeg 7.1.1 + LAME 3.100 tĩnh, cấu hình LGPL, chép văn bản giấy phép, kiểm tra không phụ thuộc thư viện ngoài hệ thống.
- Kết quả nằm ở `resources/ffmpeg/<os>-<arch>/` và được electron-builder chép vào `Resources/ffmpeg` của ứng dụng.

## 5. Ký số (khuyến nghị trước khi phát hành rộng)

Bản hiện tại không ký số (xem hướng dẫn mở trong HUONG-DAN-CAI-DAT.md). Để bỏ cảnh báo:
- macOS: tài khoản Apple Developer (99 USD/năm) → chứng chỉ "Developer ID Application" → đặt `CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` làm *Secrets* của repo, bỏ `identity: null` trong package.json và bật `notarize`.
- Windows: chứng chỉ ký mã (OV/EV hoặc Azure Trusted Signing) → `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD`.

## 6. Quản lý phiên bản

- Đánh số **SemVer** `MAJOR.MINOR.PATCH` trong `package.json` (`npm version patch|minor|major` tự tạo commit + tag).
  - PATCH: sửa lỗi, không đổi dữ liệu. MINOR: thêm tính năng, tương thích dữ liệu cũ. MAJOR: thay đổi lớn.
- Thay đổi cấu trúc CSDL: **chỉ thêm** migration mới vào cuối mảng `MIGRATIONS` trong `src/main/db.ts` (không sửa migration cũ). Lần mở đầu tiên sau cập nhật, phần mềm tự sao lưu rồi nâng cấp.
- Mỗi giai đoạn ổn định được lưu thành một commit git (lịch sử: Giai đoạn 1 → Giai đoạn 2–4 → CI → tài liệu).
- Phần mềm **không tự cập nhật**. Cập nhật bằng cách cài đè bộ cài mới khi không có sự kiện; dữ liệu giữ nguyên.
- Trước sự kiện lớn: chốt một phiên bản đã chạy thử, không cập nhật trong tuần diễn ra sự kiện.

## 7. Thêm nhạc mặc định vào bộ cài cho phiên bản sau

Nhạc mặc định nằm trong `resources/library/` và được đóng gói vào bộ cài (thư mục `Resources/library`).

1. Chép file vào `resources/library/classic/` hoặc `resources/library/modern/` (tên file không dấu, không khoảng trắng). Không chỉnh sửa/nén lại file.
2. Thêm một mục vào `resources/library/library.source.json`: `uid` mới, duy nhất (ví dụ `kea.modern.<ten>.v1`), `file`, `original_name`, `title` (theo mẫu "Nhạc … – Hiện đại 01"), `group` (`traditional`/`modern`), `categories` (khóa danh mục trong `src/shared/defaults.ts`, dùng `pending` nếu chưa rõ). Có thể thêm bài vào `templates`.
3. Chạy `npm run lib:build` để sinh `library.json` (mã băm, dung lượng, thời lượng). CI sẽ kiểm tra `library.json` khớp đúng với file nhạc.
4. Tăng phiên bản trong `package.json`, commit, đẩy lên `main` → CI tạo bộ cài mới.

Quy tắc an toàn khi cập nhật:
- **Đổi nhóm / tên / danh mục của bài đã phát hành:** sửa giá trị mới trong `library.source.json` và ghi giá trị cũ vào `formerly` (ví dụ `"formerly": {"title": ["…– Cổ điển 01"], "group": ["traditional"], "categories": [["onstage"]]}`). Khi cập nhật, máy đã cài chỉ đổi những bài còn giữ đúng giá trị cũ; bài người dùng đã tự sửa thì giữ nguyên. Có thể chuyển file sang thư mục khác (`classic/` ↔ `modern/`), dự án sẽ tự trỏ sang vị trí mới.
- **Không bao giờ đổi `uid` của bài đã phát hành.** Muốn thay bản ghi âm khác thì tạo bài mới với `uid` mới; bài cũ trong các dự án vẫn giữ nguyên.
- Khi người dùng cài bản mới: chỉ bài mặc định **còn thiếu** được thêm vào; bài người dùng đã sửa tên/danh mục/yêu thích hoặc đã xóa được tôn trọng; nhạc người dùng tự thêm, dự án, cài đặt giữ nguyên; đường dẫn tự cập nhật nếu thư mục cài đặt thay đổi.
- Phần mềm tự sao lưu CSDL trước khi nâng cấp cấu trúc dữ liệu (`Backups/kimchi-<thời gian>-before-upgrade-v<n>.sqlite`).

