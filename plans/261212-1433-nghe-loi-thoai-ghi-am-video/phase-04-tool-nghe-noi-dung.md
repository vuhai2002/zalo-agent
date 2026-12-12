# Phase 04 - Tool nghe_noi_dung + luật persona

## Overview
- Ưu tiên: cao. Trạng thái: chưa làm. Cần phase 02, 03.

## Requirements
- Input: `url` (link TikTok/Facebook/Instagram) HOẶC `mucSo` (tệp âm thanh/video/tin thoại thứ mấy tính từ mới nhất), `tuKyTu` để đọc tiếp.
- Link: whitelist -> suất -> metadata (chặn > trần phút TRƯỚC khi tải) -> lấy byte trong hàng đợi tải video (yt-dlp ưu tiên luồng chỉ âm thanh) -> chép lời. Cache bản chép trong RAM theo URL (LRU nhỏ, 1 giờ).
- Tệp trong chat: chọn trong các dòng `tep_dinh_kem` là âm thanh/video (loại `thoai`/`video` hoặc đuôi âm thanh/video), dùng `lay-loi-thoai-tep`.
- Kết quả: phần đầu do máy chủ dựng (thời lượng, số đoạn), bản chép bọc nonce, chia trang theo `ATTACHMENT_READ_MAX_CHARS`.
- `doc_file` gặp tệp âm thanh/video: chỉ sang `nghe_noi_dung`, KHÔNG ghi lỗi vĩnh viễn.
- Luật persona (gắn theo tool): tin thoại là lời người dùng nói; máy chép có thể sai từ đồng âm; hỏi về lời trong video/ghi âm/link thì gọi tool.
- `runsInScheduledTurn: false`. Kênh bot: chỉ chế độ link.
- Host CDN Zalo thêm `dlfl.me`, `cscvdl.com`, `cscfdl.com` (kho lưu trữ tải thành công hàng nghìn tệp từ đó).

## Related files
- Tạo: `src/agent/tools/nghe-noi-dung-tool.ts`, `nghe-noi-dung-tool-description.ts`, `src/nghe/lay-loi-thoai-link.ts` + test.
- Sửa: `tool-catalog-read.ts`, `persona-tool-rules.ts`, `doc-file-tool.ts`, `lay-noi-dung-tep.ts`, `tai-tep-zalo.ts`, `src/video/tai-video-vao-ram.ts` (đối số yt-dlp ưu tiên âm thanh).

## Success criteria
- Test tool: mọi nhánh hỏng là `ketQuaLoi`; trần phút chặn trước khi tải; hoàn suất khi hỏng.
- `persona-tool-rules.test.ts` vẫn khớp registry.
