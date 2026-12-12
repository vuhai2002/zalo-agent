# Phase 03 - Nhận tin thoại/video và chép lời trong lượt

## Overview
- Ưu tiên: cao. Trạng thái: chưa làm. Cần phase 02.

## Requirements
- Parser: `chat.voice` -> tệp loại `thoai` (href, cỡ khai); `chat.video.msg` -> tệp loại `video` (href, thời lượng từ `params.duration`). Không còn bị bộ lọc bỏ như "không có nội dung".
- `tep_dinh_kem` thêm cột `loai` (NULL = tệp thường). Dòng lịch sử ghi thẻ `[tin nhắn thoại]` / `[video gửi kèm, dài m:ss]`.
- Đầu lượt (và với tin chen): tin thoại được chép lời trước khi dựng nội dung cho model; dòng lịch sử của chính tin đó cập nhật thành `[tin nhắn thoại m:ss, chép lời] <lời>`.
- Hỏng (hết hạn, hết suất, router lỗi, tool tắt) -> thẻ nói rõ bot chưa nghe được, model nói thật.
- Bản chép cache trong dòng `tep_dinh_kem` (vòng đời sẵn có).

## Related files
- Sửa: `src/zalo/zalo-message-parser.ts`, `src/attachments/attachment-schema.ts`, `attachment-store.ts`, `src/conversation/database.ts`, `history-store.ts`, `src/zalo/record-incoming-message.ts`, `src/zalo/message-turn-processor.ts`, `src/agent/batch-to-user-lines.ts`.
- Tạo: `src/nghe/lay-loi-thoai-tep.ts`, `src/nghe/chep-loi-tin-thoai-trong-luot.ts` + test.

## Success criteria
- Test lượt thật (model giả): tin thoại tới -> model nhận dòng có lời; lịch sử lượt sau có lời; tin chen thoại cũng được chép.
- Tool tắt -> không gọi router, thẻ "bot không nghe tin thoại".

## Risk
- Chép lời làm chậm đầu lượt: tin thoại <= 300 giây = <= 3 đoạn x ~6 giây. Có dấu "đang nhập" che.
