# Hướng dẫn sử dụng — KIMCHI EVENT AUDIO PRO

Giao diện mặc định tiếng Việt; nút **EN/VI** trên thanh trên cùng để đổi ngôn ngữ.

## 1. Bố cục màn hình

- **Cột trái**: Trang chủ, Thư viện, Dự án, Danh sách tiết mục (Cue), Soundboard, Chuyển đổi, Lịch sử, Kiểm tra trước sự kiện, Cài đặt.
- **Giữa**: nội dung trang đang mở.
- **Phải** (kéo mép để đổi độ rộng): ĐANG PHÁT, TIẾP THEO, ghi chú đạo diễn, dạng sóng, thời gian còn lại cỡ lớn, đồng hồ mức L/R.
- **Dưới**: điều khiển Deck A (chương trình) và Deck B (nhạc nền), âm lượng tổng, thiết bị đang ra, nút **PANIC STOP**.
- Màu nút: Xanh = Phát, Vàng = Tạm dừng, Cam = Fade Out, Đỏ = Dừng.

## 2. Thư viện nhạc

Từ phiên bản 1.1.0, thư viện có **nhạc mặc định đi kèm bộ cài** (do KIMCHI MEDIA cung cấp), dùng chung cho mọi dự án, chạy offline.

- **3 tab:** TẤT CẢ / NHẠC CỔ ĐIỂN – CLASSIC EVENT MUSIC / NHẠC HIỆN ĐẠI – MODERN EVENT MUSIC. Mỗi bài có nhãn màu Cổ điển/Hiện đại; bài đi kèm bộ cài có thêm nhãn "Mặc định".
- Nhóm Cổ điển (nhạc truyền thống, nhạc đại biểu) có sẵn 11 bài, tên hiển thị theo mẫu "Nhạc trao hoa – Cổ điển 01"; tên file gốc vẫn được giữ và xem được trong ⋯ → Sửa thông tin. File nhạc gốc **không bị cắt, đổi chất lượng hay sao chép** vào từng dự án.
- Nhóm Hiện đại có sẵn 12 bài (mời/giới thiệu đại biểu, trao hoa – trao quà, vinh danh, MC, Key Moment, nhạc chờ livestream); bạn có thể thêm nhạc của mình vào nhóm này.
- Danh mục theo mục đích (đón khách, tiến vào hội trường, chào cờ – quốc ca, trao hoa, trao quà, trao thưởng, quay số may mắn, chúc mừng sinh nhật, bế mạc… và **"Chờ phân loại"**). Thêm / đổi tên / xóa danh mục tùy ý.
- Lọc: danh mục, Yêu thích ★, Chưa gán danh mục, phong cách, tâm trạng, BPM, thời lượng; tìm kiếm. Sắp xếp: thứ tự thủ công (kéo thả), tên, thời lượng, mới thêm.
- Mỗi dòng: ★ yêu thích, 🎧 nghe thử (**Preview Output**, không ra loa sân khấu), ▶ phát Deck A, **+ Dự án** (thêm vào dự án đang mở), ⋯ (sửa thông tin, đổi tên, chuyển Cổ điển ↔ Hiện đại, phát Deck B, lên đầu/xuống cuối, xóa).
- **Nhập nhạc:** nhiều file một lần, cả thư mục (kể cả thư mục con), hoặc kéo thả. Phần mềm kiểm tra trùng lặp bằng mã băm SHA-256: file đã có sẽ không bị thêm lần hai.
- Xóa một bài khỏi thư viện **không** xóa file gốc; xóa một dự án **không bao giờ** xóa nhạc trong thư viện. Bài mặc định đã xóa sẽ không tự xuất hiện lại khi cập nhật phần mềm.
- **⋯ Sao lưu & cập nhật:** sao lưu toàn bộ dữ liệu; xuất gói thư viện `.kealib` (chọn bài, kèm bộ nhạc mẫu) để chép sang máy khác; nhập gói `.kealib` (bỏ qua bài đã có, kiểm tra toàn vẹn file).

### Bộ nhạc mẫu
- Có sẵn 4 bộ: Hội nghị, Kỷ niệm thành lập, Lễ trao giải, Year End Party / Gala Dinner (bản Cổ điển).
- Nút **Bộ nhạc mẫu** để tạo, sửa, đổi tên, xóa bộ; hoặc **lưu danh sách tiết mục của dự án hiện tại thành bộ mẫu**.
- Khi tạo dự án mới, chọn bộ mẫu để có ngay danh sách tiết mục. Trong dự án đang mở cũng có thể áp dụng thêm bộ mẫu.

### Thêm nhạc từ thư viện vào dự án
- Trong danh sách tiết mục bấm **+ THÊM NHẠC TỪ THƯ VIỆN**: chọn Cổ điển / Hiện đại / Tất cả, lọc theo mục đích, tìm kiếm, nghe thử, chọn nhiều bài.
- **Thêm vào cuối** hoặc **Chèn sau dòng đang chọn**; hoặc kéo bài từ bảng chọn thả thẳng vào vị trí mong muốn.
- Một bài có thể dùng nhiều lần trong cùng dự án. Đổi tên hiển thị, in/out, fade… trong dự án **không ảnh hưởng** bài gốc trong thư viện.
- Chọn hoặc thêm nhạc **không bao giờ tự phát**.

## 2b. Nhạc nghi thức (ô lớn, bấm là phát)

Mục **Nhạc nghi thức** ở thanh bên trái dành cho lúc đang diễn, khi cần phát nhanh một bài nghi thức:

- Màn hình chỉ có 2 mục lớn: **NHẠC CỔ ĐIỂN** và **NHẠC HIỆN ĐẠI**. Bấm vào một mục để hiện các ô lớn.
- Mỗi ô ghi rõ mục đích (ví dụ "Nhạc mời đại biểu lên sân khấu"), số thứ tự bài (01, 02…) và thời lượng. Các ô xếp theo thứ tự nghi thức.
- **Bấm một ô là phát ngay ra loa sân khấu (Deck A).** Ô đang phát có viền xanh, thanh tiến trình và thời gian còn lại.
- Đang phát mà bấm **ô khác**: nhạc cũ nhỏ dần và chuyển mượt sang bài mới (crossfade), không bị ngắt đột ngột.
- Bấm lại **đúng ô đang phát**: không có gì xảy ra (để lỡ bấm hai lần cũng không làm dừng hay phát lại từ đầu).
- Muốn dừng: bấm nút cam **FADE OUT** (nhạc nhỏ dần rồi tắt), hoặc nút Dừng / PANIC STOP như bình thường.
- Hết bài thì dừng, không tự chuyển sang bài khác.
- Mở mục này hoặc chọn nhóm **không bao giờ tự phát nhạc**. Dùng được cả khi đang bật Show Mode.
- Nhạc bạn tự thêm vào thư viện cũng hiện thành ô trong nhóm Cổ điển/Hiện đại tương ứng.

## 3. Dự án sự kiện

Tạo dự án: tên, khách hàng, ngày, địa điểm, kỹ thuật phụ trách, ghi chú. Có thể nhân bản dự án (trạng thái tiết mục được đặt lại), đóng gói `.keapack` để mang sang máy khác.

## 4. Danh sách tiết mục (Cue list)

- **Thêm**: nút Thêm file (Ctrl/Cmd+O, chọn nhiều file) hoặc **kéo thả** file từ Finder/Explorer. Video (MP4/MOV/MKV/AVI/WEBM…) và AIFF được tự tách/chuyển sang âm thanh trong nền.
- Số thứ tự 01, 02… tự đánh; **kéo** dòng để sắp xếp; chèn sau dòng đang chọn; nhân bản; xóa.
- Đổi **tên hiển thị** (không ảnh hưởng file) hoặc **đổi tên file thật** (chỉ với file nằm trong thư mục nhạc của phần mềm, không đổi khi đang phát).
- **Thay file** giữ nguyên thông tin tiết mục.
- Trạng thái: Chờ / Đã phát / Hủy / Hoãn; màu dòng; ghi chú kỹ thuật.
- Nhập / xuất **Excel (.xlsx)** và **CSV**.
- Nút ▶ cạnh STT: phát ngay tiết mục đó trên Deck A (nút "phát nhanh").

### Trình sửa tiết mục (Cue editor)
Điểm vào/ra (In/Out) trên dạng sóng, fade vào/ra, âm lượng riêng, lặp, hành động khi hết bài (dừng / phát tiết mục tiếp / lặp), ghi chú đạo diễn, nhiều điểm cue để nhảy nhanh.

## 5. Điều khiển khi diễn

| Phím | Tác dụng |
|---|---|
| Space | Phát / Tạm dừng / Tiếp tục |
| Enter | Phát tiết mục đang chọn (GO) |
| ↑ / ↓ | Chọn tiết mục trên / dưới |
| Ctrl/Cmd + . | Dừng Deck A |
| Ctrl/Cmd + → / ← | Tiết mục tiếp / trước |
| F8 / F9 | Fade Out / Fade In |
| Ctrl/Cmd + R | Phát lại từ đầu |
| Ctrl/Cmd + L | Bật/tắt lặp |
| Ctrl/Cmd + M | Tắt tiếng |
| Ctrl/Cmd + B | Phát/dừng nhạc nền (Deck B) |
| Shift + Esc | **PANIC STOP** (dừng mọi âm thanh) |
| F1–F7 | Phím nhanh: đón đại biểu, trao hoa, trao giải, nhạc nền, vỗ tay, trống dồn, công bố giải |
| Ctrl/Cmd + F / O / S | Tìm / thêm file / lưu |

Tất cả phím đều đổi được trong **Cài đặt → Phím tắt**. Phím điều khiển **không hoạt động khi đang gõ chữ** trong ô nhập. F1–F7 gán bài/pad trong **Cài đặt → Phím nhanh F1–F7**.

**Chế độ Deck A**: Thủ công (mặc định, khuyên dùng cho tiết mục biểu diễn — hết bài thì dừng), Tự phát tiếp, Lặp. **Deck B**: Nhạc nền (mặc định), Thủ công, Lặp; ở chế độ nhạc nền, phát lần lượt bài nhạc nền của dự án hoặc một danh mục thư viện. Khi Deck A hoặc soundboard phát, nhạc nền tự **giảm (ducking)** rồi khôi phục.

**Show Mode** (nút trên thanh trên): khóa chỉnh sửa danh sách, ngăn máy Sleep (khi được cho phép), hỏi xác nhận khi thoát.

**An toàn**: không tự phát khi mở phần mềm, mở dự án, phục hồi sau sự cố hay khi chọn dòng; không xóa/thay file đang phát; cảnh báo sắp hết bài (mặc định 15 giây); cảnh báo thiết bị bị ngắt; hỏi trước khi thoát nếu đang phát.

## 6. Soundboard

16 nhóm hiệu ứng: Vỗ tay, Reo hò, Drum Roll, Công bố giải, Trống chiến thắng, Bùng nổ, Chuyển cảnh, Whoosh, Impact, Riser, Countdown, Game Show, Lucky Draw, Hài hước, Thông báo, Kết thúc. Mỗi pad: file riêng, tên, màu, phím tắt, âm lượng, phát một lần/lặp, chồng tiếng/thay thế. Tạo nhiều trang cho từng chương trình. Bộ cài kèm 14 hiệu ứng tự tổng hợp (CC0); **Vỗ tay và Reo hò cần bạn tự thêm file** (không kèm sẵn).

## 7. Chuyển đổi & xử lý âm thanh

- **Chuyển đổi hàng loạt**: đầu vào MP3/WAV/AAC/M4A/FLAC/OGG/AIFF/MP4/MOV/MKV/AVI/WEBM → MP3 320k 48kHz (mặc định) hoặc WAV 16/24-bit 48kHz. Có tiến độ, giữ nguyên file gốc, tùy chọn thêm vào dự án / thư viện, chạy nền không làm gián đoạn nhạc đang phát. Báo lỗi file hỏng hoặc video không có tiếng.
- **Xử lý**: cắt đầu/cuối, bỏ khoảng lặng, fade, phân tích âm lượng (LUFS, True Peak, clipping), chuẩn hóa LUFS. **Nghe thử trước khi áp dụng**, có **Hoàn tác**, không bao giờ ghi đè file gốc (tạo phiên bản mới).

## 8. Kiểm tra trước sự kiện

Kiểm tra: file tồn tại & giải mã được, thiết bị Program/Preview, âm lượng tổng, video chưa chuyển đổi, âm lượng bất thường/clipping, tiết mục chưa có file, file ngoài thư mục phần mềm (USB), dung lượng trống, sao lưu gần nhất. Kết quả: **Sẵn sàng / Cảnh báo / Lỗi**.

## 9. Lịch sử, sao lưu, phục hồi sự cố

- **Lịch sử phát**: ghi lại bài, thời điểm, deck; xuất CSV.
- **Sao lưu**: tự động khi mở + nút Sao lưu ngay; phục hồi từ danh sách hoặc từ file.
- **Sự cố**: nếu phần mềm bị tắt đột ngột, lần mở sau hiện thanh "Phục hồi": đưa tiết mục và vị trí về chỗ cũ **nhưng không tự phát**.

## 10. Stream Deck / bàn điều khiển

Stream Deck (và các thiết bị gửi phím) dùng được ngay bằng cách gán phím tắt (ví dụ nút "GO" = Enter, "PANIC" = Shift+Esc). Ánh xạ MIDI chưa có trong bản 1.0 (xem GIOI-HAN-VA-LOI-CON-LAI.md).
