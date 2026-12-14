# Phase 03 - Cửa sổ lịch sử neo để ảnh cũ trúng cache

Ưu tiên: cao. Trạng thái: chờ duyệt. Phụ thuộc: phase 02.

## Vì sao

Router đã cache tiền tố theo khóa phiên (`x-session-id`, mỗi thread một khóa). Đo: lịch sử chỉ nối thêm thì lượt sau trúng 85% kể cả ảnh; cửa sổ trượt (bỏ tin đầu) thì chỉ còn 2.688 token. Bot hiện lấy `HISTORY_CONTEXT_LIMIT` (prod 25) tin MỚI NHẤT mỗi lượt -> đầu cửa sổ đổi mỗi lượt -> mọi ảnh trong lịch sử bị tính lại từ đầu, log prod xác nhận chỉ trúng ~14.700 token (phần lời dặn + tool).

## Yêu cầu

- Cột `threads.history_anchor_id`. Lịch sử của lượt = mọi tin từ mốc neo tới nay (đã lọc như cũ). Số tin vượt `2 x HISTORY_CONTEXT_LIMIT` thì dời mốc để còn đúng `HISTORY_CONTEXT_LIMIT` tin -> một lần trượt cache, sau đó lại chỉ nối thêm.
- Bộ tóm tắt lấy mốc neo làm ranh giới "đã rớt khỏi cửa sổ" (thay cho N tin mới nhất), để tóm tắt và cửa sổ đổi cùng lúc thay vì lệch nhịp.
- Trần ảnh tính trong cửa sổ neo, từ mới về cũ; chỉ đổi tập ảnh có pixel khi vượt trần hoặc khi dời mốc.
- Dòng system "được {tên} nhắc đến" trong nhóm đổi theo NGƯỜI GỬI -> mỗi lần người khác tag bot là trượt cache cả lịch sử. Bỏ tên khỏi dòng đó (tên đã có trong dòng tin của lượt).
- Xóa hẳn session / prune: mốc trỏ tới tin không còn thì coi như mốc = tin cũ nhất còn lại.

## File

- Sửa: `src/conversation/database.ts` (cột mới, idempotent), `src/conversation/history-store.ts` (đọc theo mốc), `src/agent/agent-loop.ts`, `src/conversation/thread-summarizer.ts`, `src/agent/persona-prompt.ts`.

## Test

- Lượt liên tiếp trong cùng cửa sổ: messages lượt sau bắt đầu bằng messages lượt trước (trừ phần đuôi của lượt).
- Vượt 2N -> dời mốc còn N; mốc mồ côi; tóm tắt phủ đúng phần trước mốc.
- Nhóm: hai người khác nhau tag bot -> system prompt giống nhau.

## Thành công

- Đo trên prod sau deploy: lượt hỏi tiếp về album có `cachedTokens` gần bằng phần tiền tố (đọc log `cachedTokens` / `usage`).
