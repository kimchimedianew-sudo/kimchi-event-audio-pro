# Bộ kiểm thử và kết quả

## Kiểm thử đơn vị — `npm test` (tests/unit/core.test.ts, tests/unit/library.test.ts)

18 kiểm thử chạy trên CSDL và FFmpeg thật (không giả lập):

1. Định dạng / đọc thời gian
2. Nhận diện tiêu đề cột tiếng Việt khi nhập Excel
3. Đọc kết quả đo âm lượng của FFmpeg
4. Khởi tạo 28 danh mục + soundboard; ghi nguyên tử
5. Phục hồi khi file CSDL chính hỏng (dùng `.prev`)
6. Thêm file (sao chép vào kho), đánh số, sắp xếp, chèn, nhân bản, đổi tên
7. Thay file giữ thông tin tiết mục
8. Tự chuyển video → MP3 320k/48k; phát hiện video không tiếng và file hỏng
9. Xuất / nhập lại danh sách (xlsx và csv)
10. Nhân bản dự án, đặt lại trạng thái
11. Đóng gói dự án kèm nhạc và nhập trên "máy khác"
12. Sao lưu và phục hồi CSDL
13. Kiểm tra trước sự kiện phát hiện file thiếu, hỏng, chưa chuyển, clipping, tiết mục trống
14. Chuyển WAV 24-bit 48 kHz có tiến độ
15. Tính dạng sóng
16. Phát hiện clipping, đo LUFS
17. Cắt lặng, fade, chuẩn hóa ra file mới; file gốc không đổi
18. Áp dụng xử lý thành phiên bản mới và hoàn tác

Thư viện nhạc (1.1.0, tests/unit/library.test.ts):

19. Tệp `library.json` khớp đúng 18 file nhạc gốc (mã băm SHA-256, dung lượng)
20. Cài nhạc mặc định vào thư viện (liên kết file, không sao chép)
21. Sửa/xóa bài mặc định được giữ qua lần khởi động sau; không thêm trùng
22. Đổi thư mục cài đặt: đường dẫn tự cập nhật
23. Dự án dùng nhạc thư viện; xóa dự án không xóa nhạc
24. Bộ nhạc mẫu: tạo, áp dụng, lưu từ dự án
25. Chống trùng bằng mã băm, nhập thư mục, gói `.kealib` xuất/nhập
26. Gói dự án `.keapack` dùng lại nhạc có sẵn trên máy
27. Cập nhật phiên bản: bài mặc định được chuyển nhóm/đổi tên/đổi danh mục và đổi vị trí file đúng, nhưng tên và danh mục người dùng đã sửa được giữ; dự án trỏ đúng file mới
28. Nâng cấp từ CSDL phiên bản 1.0 (dữ liệu, danh mục tùy chỉnh, cài đặt được giữ)

## Kiểm thử đầu-cuối — `npm run test:e2e` (tests/e2e/run.mjs)

Điều khiển ứng dụng Electron thật bằng bàn phím/chuột qua Playwright, dữ liệu trong thư mục tạm, 25 kịch bản:

1. Khởi động: giao diện tiếng Việt, không tự phát nhạc
2. Tạo dự án qua giao diện
3. Thêm nhiều file (âm thanh + video), video tự chuyển MP3
4. Chọn dòng KHÔNG phát nhạc
5. Enter phát tiết mục đang chọn; đồng hồ chạy
6. Space: Tạm dừng / Tiếp tục
7. Phím tắt không kích hoạt khi đang gõ ô tìm kiếm
8. Deck B nhạc nền + tự giảm (ducking) khi Deck A phát
9. F8 Fade Out dừng Deck A; nhạc nền khôi phục
10. Soundboard: bấm hiệu ứng Drum Roll
11. PANIC STOP dừng mọi âm thanh
12. Kéo thả sắp xếp, STT tự cập nhật
13. Đổi tên hiển thị (không đổi file)
14. Thiết lập cue: in/out, fade, cue point, lưu
15. Show Mode khóa chỉnh sửa
16. Kiểm tra trước sự kiện
17. Thư viện, chuyển đổi, cài đặt, lịch sử hiển thị
18. Thư viện mặc định: 11 bài Cổ điển + 12 bài Hiện đại, lọc theo tab, yêu thích
19. Tạo dự án mới từ bộ nhạc mẫu
20. + THÊM NHẠC TỪ THƯ VIỆN: chọn nhiều, thêm cuối, chèn, kéo thả — không tự phát
21. Bộ nhạc mẫu: lưu từ dự án, mở trình quản lý
22. Nhạc nghi thức: 2 mục, ô lớn bấm là phát, bấm lại ô đang phát không dừng, chuyển ô crossfade, FADE OUT
23. Chuyển sang tiếng Anh
24. Đóng phần mềm khi đang phát phải hỏi xác nhận
25. Phục hồi sau sự cố: đúng vị trí, KHÔNG tự phát

Ảnh chụp màn hình lưu ở `tests/e2e/screenshots/`. Đặt `KEA_APP_EXE` để chạy trên ứng dụng đã đóng gói.

## Kết quả đã chạy (phiên bản 1.4.0, 02/01/2027, Electron 45)

| Bộ | Đối tượng | Kết quả |
|---|---|---|
| TypeScript typecheck | toàn bộ mã | sạch, 0 lỗi |
| Unit | mã nguồn | **28/28 PASS** |
| E2E | bản build `dist/` | **25/25 PASS** |
| E2E | bản đóng gói Linux (`release/linux-unpacked`, AppImage) | **25/25 PASS** |
| Unit (với FFmpeg LGPL đi kèm) | macOS 15 arm64, macOS 15 Intel, Windows Server 2022 (GitHub Actions) | **28/28 PASS** trên cả 3 |
| E2E | ứng dụng đóng gói macOS arm64 (từ bản build DMG) | **25/25 PASS** |
| E2E | ứng dụng đóng gói macOS Intel x64 | **25/25 PASS** |
| E2E | ứng dụng đóng gói Windows x64 (win-unpacked, cùng nội dung với bộ cài NSIS) | **25/25 PASS** |

Ghi chú: E2E trên CI chạy trên thư mục ứng dụng đã đóng gói (`.app` / `win-unpacked`) – chính là nội dung được đưa vào DMG/EXE. Thao tác cài đặt bằng DMG/EXE (kéo vào Applications, chạy trình cài NSIS) chưa được tự động hóa và cần thử thủ công một lần.

Lưu ý: kiểm thử trong container dùng thiết bị âm thanh ảo (đồng hồ âm thanh chạy thật, vị trí phát/fade/ducking đo được), **không có loa/card âm thanh vật lý** — xem GIOI-HAN-VA-LOI-CON-LAI.md.

## Kiểm thử thủ công khuyến nghị trên máy thật (trước sự kiện đầu tiên)

- Chọn card âm thanh USB làm Program, tai nghe làm Preview; xác nhận nghe thử không ra loa.
- Rút card âm thanh khi đang phát: phải tắt tiếng + cảnh báo đỏ, không tự chuyển ra loa laptop.
- Chạy liên tục 6–8 giờ với Deck B nhạc nền lặp + Deck A phát định kỳ; theo dõi RAM (Activity Monitor / Task Manager).
- Bật Show Mode, để máy rảnh 30 phút: máy không được Sleep.
- Stream Deck: gán nút phát phím Enter / Shift+Esc.
