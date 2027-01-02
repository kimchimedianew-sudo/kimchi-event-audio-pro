# KIMCHI EVENT AUDIO PRO

Phần mềm phát nhạc và điều khiển âm thanh cho sự kiện — KIMCHI MEDIA. Chạy hoàn toàn offline trên macOS (Apple Silicon / Intel) và Windows 10/11 64-bit.

- Thư viện nhạc sự kiện: nhạc mặc định đi kèm bộ cài (11 bài Cổ điển + 12 bài Hiện đại của KIMCHI MEDIA), nhóm Cổ điển / Hiện đại, danh mục theo mục đích, bộ nhạc mẫu, thêm nhạc vào dự án bằng bảng chọn hoặc kéo thả
- Dự án sự kiện + danh sách tiết mục (kéo thả, Excel/CSV, đóng gói sang máy dự phòng)
- Nhạc nghi thức: 2 mục Cổ điển / Hiện đại, ô lớn dễ nhìn, bấm là phát
- Điều khiển trực tiếp: Deck A (chương trình), Deck B (nhạc nền, tự giảm), Soundboard 16 nhóm, nghe thử tách biệt khỏi loa sân khấu, PANIC STOP
- Chuyển đổi/xử lý âm thanh bằng FFmpeg (video → MP3/WAV, cắt lặng, fade, chuẩn hóa LUFS, hoàn tác)
- Kiểm tra trước sự kiện, Show Mode, tự lưu, sao lưu, phục hồi sau sự cố

## Tài liệu

| Tài liệu | Nội dung |
|---|---|
| [docs/HUONG-DAN-CAI-DAT.md](docs/HUONG-DAN-CAI-DAT.md) | Cài đặt trên macOS / Windows |
| [docs/HUONG-DAN-SU-DUNG.md](docs/HUONG-DAN-SU-DUNG.md) | Hướng dẫn sử dụng, phím tắt |
| [docs/KIEN-TRUC.md](docs/KIEN-TRUC.md) | Kiến trúc phần mềm |
| [docs/BUILD-VA-PHIEN-BAN.md](docs/BUILD-VA-PHIEN-BAN.md) | Build, đóng gói, quản lý phiên bản |
| [docs/KIEM-THU.md](docs/KIEM-THU.md) | Bộ kiểm thử và kết quả |
| [docs/GIOI-HAN-VA-LOI-CON-LAI.md](docs/GIOI-HAN-VA-LOI-CON-LAI.md) | Giới hạn, lỗi còn lại |
| [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) | Giấy phép thư viện bên thứ ba |

## Bắt đầu nhanh (nhà phát triển)

```bash
npm ci && npm run build && npm start
npm test && npm run test:e2e
```

© KIMCHI MEDIA. Nhạc mặc định đi kèm do KIMCHI MEDIA cung cấp và chịu trách nhiệm về quyền sử dụng/phân phối.
