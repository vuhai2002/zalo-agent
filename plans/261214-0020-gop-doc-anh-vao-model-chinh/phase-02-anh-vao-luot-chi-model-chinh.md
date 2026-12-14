# Phase 02 - Ảnh chỉ qua model chính, cụm tin thành từng tin, ảnh tin trả lời

Ưu tiên: cao. Trạng thái: chờ duyệt. Phụ thuộc: phase 01.

## Yêu cầu

- Chế độ ảnh còn hai: `native` và `blind`. Bỏ `describe`, `hybrid`, bước mô tả trước lượt, nhãn "[Máy đọc ảnh phụ ...]". Router từ chối ảnh (4xx) -> dựng lại ở `blind`, thử 1 lần.
- Cụm tin của lượt dựng thành TỪNG TIN user riêng, mỗi tin = ảnh của nó + dòng chữ của nó, Y HỆT cách `historyToModelMessages` sẽ dựng chính tin đó ở lượt sau. Hai lợi ích một lần:
  - 2 ảnh + 2 yêu cầu không còn bị dồn "ảnh lên đầu, chữ xuống dưới".
  - Lượt sau, phần tiền tố tới hết cụm này trùng byte với lượt này -> album vừa gửi trúng cache ngay lượt hỏi tiếp (hiện tại gộp một tin nên lệch hình dạng, trượt cache tại đầu cụm).
  - Lời nhắc thêm của lượt (trả lời trễ, sau gián đoạn) nối vào CUỐI tin cuối; vùng bảo vệ khỏi cắt = cả cụm (thay `soTinBaoVeCuoi: 1`). Tin chen dựng cùng kiểu.
- Tin trả lời một tin có ảnh: ảnh gốc còn lưu -> gắn ngay trước dòng tin đó kèm chữ "(ảnh của tin đang được trả lời)", cả ở lượt hiện tại lẫn khi tin đó thành lịch sử (cùng một hàm, để tiền tố khớp). Ảnh đã bị dọn -> ghi rõ không còn, nhờ gửi lại.
- NGÂN SÁCH ẢNH THEO TOKEN (dùng cỡ thật đã lưu ở phase 01), thay trần số tấm: `IMAGE_CONTEXT_BUDGET_PERCENT` (mặc định 60% ngân sách an toàn; prod 256k x 0,7 x 0,6 ~ 107k token ~ 50 ảnh 1536px). Ảnh của lượt hiện tại lấy trước (đủ một chùm 50), phần còn lại cho ảnh lịch sử từ mới về cũ. `HISTORY_IMAGE_CONTEXT_LIMIT` thành trần phụ số tấm lịch sử (mặc định 1 -> 60, max 200). Lượt vượt ngân sách: ảnh không vừa thành dòng "(ảnh N chưa xem - quá nhiều ảnh trong một lượt)" để bot nói rõ. Ảnh ngoài trần lịch sử: thẻ nói rõ ảnh cũ model không còn thấy; persona: nhờ bấm Trả lời vào ảnh đó hoặc gửi lại, không đoán.
- `MEDIA_RETENTION_DAYS` GIỮ 7 ngày (người dùng chốt 2026-12-14).

## File

- Sửa: `src/agent/agent-turn-content.ts`, `src/agent/history-to-model-messages.ts`, `src/agent/batch-to-user-lines.ts`, `src/agent/agent-loop.ts` (fallback, vùng bảo vệ, tin chen), `src/agent/persona-prompt.ts`, `src/config/env.ts`.
- Xóa: `src/agent/vision-sidecar.ts`, `src/conversation/image-description-store.ts` (+ test).

## Test (viết đỏ trước)

- Cụm 2 ảnh + 2 dòng -> 2 tin user, mỗi tin ảnh rồi chữ.
- BẤT BIẾN TIỀN TỐ: dựng messages cho lượt N rồi cho lượt N+1 (sau khi cụm N thành lịch sử + 1 câu bot) -> messages của N+1 bắt đầu bằng đúng các tin của cụm N (so sâu từng part).
- Ảnh tin trả lời: còn / đã dọn / trùng ảnh trong lịch sử.
- Ngân sách ảnh theo token: chùm 50 ảnh của lượt đủ cả; lịch sử lấy phần còn lại từ mới về cũ; lượt vượt ngân sách có dòng "chưa xem"; thẻ ảnh ngoài trần; fallback `blind`.
- Phép phá cho từng nhánh.
