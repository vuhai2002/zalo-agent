# Phase 01 - Nhận ảnh: chuẩn hóa cỡ, ảnh dạng file, chùm ảnh

Ưu tiên: cao. Trạng thái: chờ duyệt.

## Yêu cầu

### Chuẩn hóa ảnh lúc lưu (mọi ảnh: tin ảnh, ảnh dạng file, ảnh trong chùm)

- Nhận diện định dạng bằng BYTE (không tin đuôi/content-type do client khai), đọc kích thước TRƯỚC khi giải mã; quá trần điểm ảnh (vd > 100 MP) thì từ chối kèm lý do.
- Giải mã + thu nhỏ cạnh dài về `IMAGE_MAX_EDGE_PX` (mặc định 1536, ~2.000 token) + nén JPEG q85, trong TIẾN TRÌNH CON có trần RAM/thời gian (cùng khuôn render PDF; `@napi-rs/canvas` đã có sẵn, cấm chạy trong worker thread). Ảnh nhỏ hơn trần: giữ nguyên byte nếu đã là jpg/png/webp.
- Lưu ĐÚNG MỘT bản đã chuẩn hóa vào `data/media/...` - lượt này và mọi lượt sau gửi cùng byte nên trúng cache.
- Lưu kích thước vào DB để ước token THẬT (w*h/850) thay cho hằng số 700/ảnh.
- Giữ 7 ngày như cũ.

### Ảnh gửi dạng file

- `share.file` có byte là ảnh -> đường ảnh (đã có cho jpg/png/webp/gif), thêm heic/heif và tif/tiff.
- Trần tải riêng cho ảnh dạng file `IMAGE_FILE_MAX_MB` (mặc định 50; archive: p90 12,3 MB, max 389 MB), vượt trần thì dòng tin ghi rõ "ảnh quá nặng (N MB)", KHÔNG mất âm thầm. Tin ảnh thường giữ trần 8 MB.
- heic: cần bộ giải mã. Đề xuất `heic-decode` (libheif bản JS, chạy trong tiến trình con) - CHỜ người dùng chốt thêm thư viện. tif: chưa hỗ trợ, dòng tin ghi rõ.
- Tải lỗi / giải mã lỗi: dòng tin ghi rõ ảnh không đọc được và vì sao.

### Chùm ảnh

- Parser đọc `content.params`: `is_group_layout`, `group_layout_id`, `id_in_group`, `total_item_in_group` (cả `chat.photo` lẫn `chat.video.msg`). Lưu cột `messages.chum_anh` để dòng lịch sử mang cùng nhãn.
- Bộ gộp tin: cụm đang chờ có chùm CHƯA ĐỦ tấm thì CHƯA chốt, đợi tới khi đủ hoặc `ALBUM_WAIT_MS` (mặc định 30s, archive p99 24s) kể từ tấm cuối.
- Tin thuộc chùm KHÔNG bị bỏ khi chạm trần 32 (trần đó chỉ để chặn bộ nhớ khi lượt treo); trần cứng mới cho cả cụm, vd 200 tin.
- Trong lượt: xếp ảnh của chùm theo `id_in_group`; dòng mỗi ảnh mang nhãn "(ảnh 3/12 của chùm)", nhiều chùm thì đánh "chùm 1", "chùm 2" theo thứ tự tới.
- Nhiều chùm liền nhau trong một nhịp gộp -> một lượt đọc hết; chùm tới khi lượt đang chạy -> vào làm tin chen (đã có).

## File

- Sửa: `src/zalo/zalo-message-parser.ts`, `src/middleware/message-batcher.ts`, `src/conversation/media-store.ts`, `src/shared/download-image.ts`, `src/zalo/zalo-image-variant.ts` (đọc cỡ webp/gif/heic), `src/agent/token-estimate.ts`, `src/conversation/database.ts` (cột `chum_anh`, cỡ ảnh), `src/config/env.ts`.
- Tạo: `src/images/chuan-hoa-anh-den.ts` (thuần: quyết định thu nhỏ), script tiến trình con giải mã + thu nhỏ.

## Test

- Chùm 50 tấm tới lệch thứ tự, rải 20 giây -> một lượt, đủ 50, đúng thứ tự.
- Chùm thiếu tấm -> chốt sau `ALBUM_WAIT_MS`.
- 40 tin thường vẫn chạm trần cũ như trước (không nới cho tin không thuộc chùm).
- Ảnh file 20 MB png -> lưu jpg cạnh dài 1536; 120 MB -> dòng "quá nặng"; byte giả đuôi .jpg nhưng là zip -> không coi là ảnh.
- Ảnh bom kích thước (khai 30000x30000) -> từ chối trước khi giải mã.
- Phép phá cho từng nhánh.
