# Giới hạn và lỗi còn lại — phiên bản 1.4.0

Báo cáo trung thực những gì **chưa làm được** hoặc **chưa kiểm chứng được** trong môi trường phát triển hiện tại.

## A. Bộ cài đặt

| Hạng mục | Trạng thái |
|---|---|
| Bộ cài macOS Apple Silicon (DMG) | **Đã tạo** bằng GitHub Actions (macOS 15 arm64); ứng dụng bên trong qua 24/24 E2E. Thao tác cài từ DMG chưa thử thủ công. |
| Bộ cài macOS Intel (DMG) | **Đã tạo** (macOS 15 Intel); 24/24 E2E. |
| Bộ cài Windows 10/11 x64 (EXE) | **Đã tạo** (Windows Server 2022); 24/24 E2E trên ứng dụng đóng gói. Chạy trình cài NSIS chưa thử thủ công; chưa thử trên Windows 10. |
| Bản Linux AppImage | Chỉ dùng để kiểm thử. |
| Ký số Apple / Windows | Chưa có (cần chứng chỉ của KIMCHI MEDIA). Người dùng sẽ thấy cảnh báo Gatekeeper/SmartScreen lần đầu. |
| FFmpeg LGPL đi kèm | Windows: bản LGPL của BtbN, đã kiểm tra không có --enable-gpl/nonfree. macOS: biên dịch từ mã nguồn FFmpeg 7.1.1 + LAME 3.100 (LGPL). Unit test chạy với chính bản này. |

## B. Chưa kiểm chứng trên phần cứng thật

- Phát ra card âm thanh vật lý, chọn thiết bị (`setSinkId`), tách Program/Preview, phát hiện rút thiết bị: logic đã viết và kiểm thử với thiết bị ảo, **chưa thử với loa/card thật**.
- Độ trễ thực tế khi bấm phím → ra tiếng trên macOS/Windows.
- Chạy liên tục nhiều giờ (soak test) và mức dùng RAM/CPU trên laptop thật.
- Chống Sleep ở Show Mode trên macOS/Windows thật.
- Kéo thả file từ Finder/Explorer (E2E dùng đường nhập file tương đương, không mô phỏng kéo thả của hệ điều hành).

## C. Tính năng chưa có trong 1.1.0

- **Ánh xạ MIDI** (bàn MIDI, APC, Launchpad): chưa làm. Stream Deck và bàn phím macro dùng được qua phím tắt.
- **Tự nhận BPM**: chưa có; BPM nhập tay.
- **Âm thanh Vỗ tay / Reo hò mẫu**: không kèm (không tự tổng hợp được chân thực và không dùng nguồn có bản quyền). Người dùng tự thêm file vào pad.
- **Nhạc mặc định**: Cổ điển 11 bài, Hiện đại 12 bài, do KIMCHI MEDIA cung cấp. Nhóm và danh mục của các bài được chọn dựa trên tên file; nên nghe lại và chỉnh nếu cần.
- Không có hiển thị dạng sóng cho video gốc chưa chuyển đổi (phải chuyển sang âm thanh trước — làm tự động khi nhập).
- Đổi thư mục nhạc không tự di chuyển file cũ (file cũ vẫn ở chỗ cũ và vẫn phát được).

## D. Lỗi/hạn chế nhỏ đã biết

- **Bản quyền nhạc mặc định:** 18 bài nhạc đi kèm bộ cài do KIMCHI MEDIA cung cấp; quyền sử dụng và phân phối kèm phần mềm thuộc trách nhiệm KIMCHI MEDIA. Lưu ý riêng bản thu "Quốc ca": cần xác nhận nguồn bản thu được phép phân phối.
- Phân loại các bài dựa trên tên file; nên nghe lại và chỉnh danh mục nếu cần (⋯ → Sửa thông tin).

- Ở độ rộng cửa sổ ≤ 1440 px và panel phải rộng, bảng tiết mục cần cuộn ngang để thấy cột Trạng thái; thu hẹp panel phải (kéo mép) để xem đủ.
- Gói `buffers@0.1.1` (phụ thuộc gián tiếp của thư viện đọc Excel) không khai báo giấy phép trong package.json; được ghi nhận trong THIRD_PARTY_LICENSES.md.
- Định dạng WMA/WMV phụ thuộc bộ giải mã của FFmpeg đi kèm; được chuyển đổi khi nhập, không phát trực tiếp.

## E. Đề xuất bước tiếp theo

1. Chạy danh sách kiểm thử thủ công trong KIEM-THU.md trên 1 Mac + 1 PC Windows với card âm thanh thật.
2. (Tùy chọn) Mua chứng chỉ ký số; thêm MIDI ở phiên bản 1.1.
