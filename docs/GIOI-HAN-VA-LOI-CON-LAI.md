# Giới hạn và lỗi còn lại — phiên bản 1.0.0

Báo cáo trung thực những gì **chưa làm được** hoặc **chưa kiểm chứng được** trong môi trường phát triển hiện tại.

## A. Bộ cài đặt

| Hạng mục | Trạng thái |
|---|---|
| Bộ cài macOS Apple Silicon (DMG) | **Chưa tạo.** Môi trường phát triển là Linux, không build/kiểm thử DMG được. Đã có quy trình GitHub Actions tạo và chạy E2E trên macOS 15 — cần kết nối GitHub + repository để chạy. |
| Bộ cài macOS Intel (DMG) | **Chưa tạo** — như trên (máy ảo macos-15-intel). |
| Bộ cài Windows 10/11 x64 (EXE) | **Chưa tạo** — như trên (windows-2022). |
| Bản Linux AppImage | Đã tạo và qua 20/20 E2E — **chỉ dùng để kiểm thử**, không phải sản phẩm bàn giao chính. |
| Quy trình CI `.github/workflows/build.yml` | Đã viết nhưng **chưa chạy lần nào** (chưa có repository). Lần chạy đầu có thể cần chỉnh nhỏ (ví dụ đường dẫn tải FFmpeg). |
| Ký số Apple / Windows | Chưa có (cần chứng chỉ của KIMCHI MEDIA). Người dùng sẽ thấy cảnh báo Gatekeeper/SmartScreen lần đầu. |
| FFmpeg LGPL đi kèm | Script tải/biên dịch + kiểm tra cấu hình chỉ chạy trong CI; chưa xác minh được trong môi trường hiện tại. Kiểm thử ở đây dùng FFmpeg của hệ điều hành (không được phân phối). |

## B. Chưa kiểm chứng trên phần cứng thật

- Phát ra card âm thanh vật lý, chọn thiết bị (`setSinkId`), tách Program/Preview, phát hiện rút thiết bị: logic đã viết và kiểm thử với thiết bị ảo, **chưa thử với loa/card thật**.
- Độ trễ thực tế khi bấm phím → ra tiếng trên macOS/Windows.
- Chạy liên tục nhiều giờ (soak test) và mức dùng RAM/CPU trên laptop thật.
- Chống Sleep ở Show Mode trên macOS/Windows thật.
- Kéo thả file từ Finder/Explorer (E2E dùng đường nhập file tương đương, không mô phỏng kéo thả của hệ điều hành).

## C. Tính năng chưa có trong 1.0.0

- **Ánh xạ MIDI** (bàn MIDI, APC, Launchpad): chưa làm. Stream Deck và bàn phím macro dùng được qua phím tắt.
- **Tự nhận BPM**: chưa có; BPM nhập tay.
- **Âm thanh Vỗ tay / Reo hò mẫu**: không kèm (không tự tổng hợp được chân thực và không dùng nguồn có bản quyền). Người dùng tự thêm file vào pad.
- **Thư viện nhạc mẫu**: không kèm bài nhạc nào (đúng yêu cầu không dùng nhạc có bản quyền).
- Không có hiển thị dạng sóng cho video gốc chưa chuyển đổi (phải chuyển sang âm thanh trước — làm tự động khi nhập).
- Đổi thư mục nhạc không tự di chuyển file cũ (file cũ vẫn ở chỗ cũ và vẫn phát được).

## D. Lỗi/hạn chế nhỏ đã biết

- Ở độ rộng cửa sổ ≤ 1440 px và panel phải rộng, bảng tiết mục cần cuộn ngang để thấy cột Trạng thái; thu hẹp panel phải (kéo mép) để xem đủ.
- Gói `buffers@0.1.1` (phụ thuộc gián tiếp của thư viện đọc Excel) không khai báo giấy phép trong package.json; được ghi nhận trong THIRD_PARTY_LICENSES.md.
- Định dạng WMA/WMV phụ thuộc bộ giải mã của FFmpeg đi kèm; được chuyển đổi khi nhập, không phát trực tiếp.

## E. Đề xuất bước tiếp theo

1. Kết nối GitHub, tạo repository private → chạy CI để có 3 bộ cài đã qua E2E.
2. Chạy danh sách kiểm thử thủ công trong KIEM-THU.md trên 1 Mac + 1 PC Windows với card âm thanh thật.
3. (Tùy chọn) Mua chứng chỉ ký số; thêm MIDI ở phiên bản 1.1.
