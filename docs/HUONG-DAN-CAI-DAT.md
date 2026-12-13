# Hướng dẫn cài đặt — KIMCHI EVENT AUDIO PRO

Phiên bản: 1.1.1 · Nhà phát triển: KIMCHI MEDIA

## 1. Chọn đúng file cài đặt

| Máy | File | Ghi chú |
|---|---|---|
| Mac chip Apple (M1/M2/M3/M4…) | `KimchiEventAudioPro-1.1.1-mac-arm64.dmg` | Xem chip tại menu Apple → Giới thiệu máy Mac → "Chip" |
| Mac chip Intel | `KimchiEventAudioPro-1.1.1-mac-x64.dmg` | Mục "Bộ xử lý" ghi Intel |
| Windows 10/11 64-bit | `KimchiEventAudioPro-1.1.1-win-x64.exe` | Bộ cài NSIS, chọn được thư mục cài |

Các file này do quy trình build tự động (GitHub Actions) tạo ra — xem `BUILD-VA-PHIEN-BAN.md`. Phần mềm không cần Internet, không cần đăng nhập.

Yêu cầu tối thiểu: macOS 11 trở lên hoặc Windows 10 64-bit; RAM 4 GB (khuyến nghị 8 GB); màn hình từ 13 inch (1280×800); ổ đĩa trống ≥ 1 GB + dung lượng nhạc.

## 2. Cài trên macOS

1. Mở file `.dmg`, kéo biểu tượng **Kimchi Event Audio Pro** vào thư mục **Applications**.
2. Lần mở đầu tiên: bản hiện tại **chưa được ký số Apple** (chưa có Apple Developer ID), nên macOS sẽ chặn với thông báo "không thể xác minh nhà phát triển". Cách mở:
   - macOS 15 (Sequoia) trở lên: mở ứng dụng một lần (bị chặn) → vào **Cài đặt hệ thống → Quyền riêng tư & Bảo mật** → kéo xuống, bấm **Vẫn mở (Open Anyway)** → nhập mật khẩu máy.
   - macOS 14 trở xuống: chuột phải (Control + click) vào ứng dụng trong Applications → **Mở** → **Mở**.
   - Nếu vẫn báo "bị hỏng" (do cờ quarantine khi tải qua trình duyệt), mở Terminal và chạy:
     `xattr -dr com.apple.quarantine "/Applications/Kimchi Event Audio Pro.app"`
3. Chỉ cần làm một lần; từ lần sau ứng dụng mở bình thường.

## 3. Cài trên Windows

1. Chạy `KimchiEventAudioPro-1.1.1-win-x64.exe`.
2. Bản hiện tại **chưa ký số** nên Windows SmartScreen có thể hiện "Windows đã bảo vệ máy tính của bạn": bấm **Thông tin thêm (More info)** → **Vẫn chạy (Run anyway)**.
3. Chọn ngôn ngữ trình cài đặt, thư mục cài → **Cài đặt**. Có lối tắt trên Desktop và Start Menu.
4. Gỡ cài đặt: Cài đặt Windows → Ứng dụng → Kimchi Event Audio Pro → Gỡ. Dữ liệu người dùng (dự án, thư viện) **không bị xóa** khi gỡ.

## 4. Cập nhật lên phiên bản mới

Không cần gỡ bản cũ. Cài bản mới **đè lên** bản cũ:
- **macOS:** đóng phần mềm, mở file `.dmg` mới, kéo vào **Applications** và chọn **Thay thế (Replace)**. Nếu macOS chặn lần mở đầu, làm lại bước 2 ở mục 2.
- **Windows:** đóng phần mềm, chạy file `.exe` mới, cài vào cùng thư mục cũ.

Khi cập nhật:
- Dự án, thư viện nhạc bạn tự thêm, bộ nhạc mẫu, danh mục và cài đặt **được giữ nguyên**.
- Trước khi nâng cấp cấu trúc dữ liệu, phần mềm **tự sao lưu** cơ sở dữ liệu vào thư mục `Backups/`.
- Nhạc mặc định mới (ví dụ bài "Nhạc chờ trước khi sự kiện bắt đầu" ở bản 1.1.1) được thêm tự động. Bài mặc định bạn đã đổi tên hoặc đã xóa sẽ không bị thay đổi hay thêm lại.
- Không cập nhật phần mềm trong tuần diễn ra sự kiện lớn; hãy chạy thử bản mới trước.

## 5. Lần chạy đầu tiên

1. Vào **Cài đặt → Thiết bị âm thanh**:
   - **Program Output**: card âm thanh / mixer ra loa sân khấu.
   - **Preview Output**: tai nghe của kỹ thuật (phải là thiết bị khác Program; nếu trùng phần mềm chặn nghe thử để không lọt ra loa).
2. Bấm **Kiểm tra trước sự kiện** ở trang chủ để xem trạng thái Sẵn sàng / Cảnh báo / Lỗi.
3. Phần mềm không tự đổi thiết bị khi cắm/rút; nếu thiết bị Program bị ngắt, đường ra được tắt tiếng và hiện cảnh báo đỏ.

## 6. Nơi lưu dữ liệu

| | macOS | Windows |
|---|---|---|
| Dữ liệu (CSDL, sao lưu, nhật ký) | `~/Library/Application Support/Kimchi Event Audio Pro/` | `%APPDATA%\Kimchi Event Audio Pro\` |
| Thư mục nhạc mặc định | `<thư mục dữ liệu>/Media` (đổi được trong Cài đặt → Lưu trữ) | như bên trái |

- `kimchi.sqlite` — toàn bộ dữ liệu (ghi nguyên tử, có bản `.prev` dự phòng).
- `Backups/` — tự sao lưu mỗi lần mở (giữ 30 bản).
- `logs/app.log` — nhật ký để gửi kỹ thuật khi có sự cố.
- **Nhạc mặc định** (11 bài Cổ điển) nằm trong thư mục cài đặt của phần mềm, dùng chung cho mọi dự án, không bị sao chép vào từng dự án. Xóa dự án không xóa nhạc trong thư viện.

## 7. Chuyển sang máy dự phòng

Trên máy chính: **Dự án → Đóng gói dự án** → file `.keapack` (gồm danh sách tiết mục + toàn bộ file nhạc). Nếu máy dự phòng đã có sẵn bài nhạc giống hệt (ví dụ nhạc mặc định), phần mềm dùng lại bài đó, không tạo bản trùng. Chép sang máy dự phòng → **Dự án → Nhập gói dự án (.keapack)**.

## 8. FFmpeg

Bộ cài đã kèm FFmpeg bản LGPL (dùng cho chuyển đổi, phân tích âm lượng, dạng sóng). Không cần cài thêm. Có thể chỉ định bản khác trong Cài đặt → Nhập file & chuyển đổi.
