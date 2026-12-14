# Phase 04 - Xóa tool dùng model phụ, OCR PDF sang model chính

Ưu tiên: cao. Trạng thái: chờ duyệt. Phụ thuộc: phase 01.

## Yêu cầu

- Xóa tool `read_image` và `chep_chu_anh` cùng bộ so khớp hai bản đọc. Model chính đã thấy pixel (phase 01) nên không còn việc cho hai tool này; tool trả ảnh về model qua router KHÔNG chạy được (đo: ảnh thành chuỗi base64) nên không thay bằng "tool mở ảnh".
- `create_image` vẫn cần danh sách ảnh gần đây để sửa ảnh: giữ `collectRecentImagePaths` trong `chon-anh-cua-luot.ts`, bỏ phần chỉ tool đọc ảnh dùng.
- Luật chép nguyên văn (`persona-chep-nguyen-van.ts`) giữ: không trang trí, giữ hoa thường, chép tên riêng theo nét, chữ không chắc ghi (?). Bỏ câu bắt gọi `chep_chu_anh` và câu về nhãn "Máy đọc ảnh phụ".
- OCR trang PDF quét (`doc_file`): KHÔNG gửi thẳng tệp PDF được (đo: router bỏ hẳn part PDF, model báo không thấy tệp). Đường đúng: render trang thành ảnh (đã có, tiến trình con) rồi gửi ẢNH TRANG cho model chính (đo: đọc đúng dòng, 15-16s/trang). Chữ chép ra vẫn vào cache tệp sẵn có (hạn trượt `ATTACHMENT_CACHE_IDLE_HOURS`) nên hỏi tiếp về tệp KHÔNG đọc lại trang. Gọi MODEL CHÍNH (`resolveLanguageModel` + `chayStream`, chạy được với mọi provider), điều kiện `modelReadsImages()`; model chính mù thì báo "model hiện tại không đọc được ảnh". Đọc trang SONG SONG, không gộp nhiều trang một lần gọi (đo 5 trang A4 dày chữ: tuần tự 118s, gộp 1 lần gọi 112s vì thời gian nằm ở phần sinh chữ, song song 5 lần 24s; 10 lần cùng lúc 26s, 10/10 thành công). `ATTACHMENT_OCR_CONCURRENCY` mặc định 2 -> 8, max 4 -> 16. Hiện render 5 trang xong mới đọc, đọc xong mới render tiếp -> tăng song song cũng chỉ đọc tối đa 5 trang một lúc: đổi thành ĐƯỜNG ỐNG (cụm render = số song song, render cụm sau trong lúc đọc cụm trước).
- RETRY TỪNG TRANG: lỗi tạm (429, 5xx, hết giờ, mạng, stream cụt/không có finish) thử lại tối đa 2 lần, chờ 1s rồi 3s có lệch ngẫu nhiên, mỗi lần một suất song song; lỗi vĩnh viễn (400 ảnh hỏng, 401/403 khóa) không thử lại; dùng bộ phân loại lỗi provider sẵn có. Hết lượt thử: trang ghi "chưa đọc được", KHÔNG vào cache (lần hỏi sau đọc lại đúng trang đó), hoàn suất giờ. Bản bị cắt (chạm trần token ra) thử lại 1 lần với trần gấp đôi. Trang 429 dồn dập: giảm song song tạm thời thay vì cả 8 luồng cùng đập lại. Giữ trần trang/tệp, trang/giờ, timeout.

## File

- Xóa: `src/agent/tools/read-image-tool.ts`, `src/agent/tools/chep-chu-anh-tool.ts`, `src/agent/so-khop-hai-ban-doc-anh.ts` (+ test của cả ba).
- Sửa: `src/agent/tools/tool-catalog-read.ts`, `src/agent/tools/create-image-tool.ts`, `src/agent/tools/chon-anh-cua-luot.ts`, `src/agent/persona-chep-nguyen-van.ts`, `src/agent/persona-tool-rules.ts` (chỗ nhắc `read_image`), `src/agent/vision-ocr-page.ts`, `src/attachments/phu-thuoc-lay-tep.ts`, `src/attachments/ocr-cac-trang.ts`, `src/agent/tools/dung-ket-qua-doc-tep.ts`.
- Test cập nhật: `tool-registry.test.ts`, `zalo-bot/nang-luc-kenh-bot.test.ts`, `zalo-bot/chan-tool-tren-kenh-bot.test.ts`, `tool-schema-provider-compat.test.ts`, test OCR.

## Các bước

1. Đổi OCR sang model chính trước (test OCR đỏ -> xanh), vì nó còn dùng `vision-sidecar-caller`.
2. Xóa hai tool + so khớp, sửa catalog và các danh sách tool trong test.
3. Sửa persona; kiểm `persona-prompt.test.ts`.
4. Xóa `vision-sidecar-caller.ts` khi không còn ai import.

## Thành công

- Grep `sidecar` trong `src/agent` và `src/attachments` không còn kết quả.
- PDF quét vẫn chép được qua model chính (test + một lần chạy thật).
