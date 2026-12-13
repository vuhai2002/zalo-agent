# Phase 01: Bot thấy tin trả lời (quote)

## Overview
Ưu tiên: cao nhất. Người dùng bấm "Trả lời" một tin (kể cả tin 2 ngày trước) thì zca-js gửi kèm `data.quote`
(`TQuote`: `ownerId`, `globalMsgId`, `msg`, `attach`, `fromD`, `ts`). Bot hiện bỏ qua, nên câu "đổi thành 10h nhé"
trả lời một thông báo cũ thành câu vô nghĩa với model.

## Requirements
- Parser đọc `quote` -> `ParsedMessage.trichDan` (kiểm từng trường, hỏng thì bỏ - không ném).
- Ghi `messages.trich_dan` (JSON) lúc nhận tin; đọc lại ở lịch sử.
- Dòng model: `[trả lời tin của <tên> lúc dd/mm hh:mm: "<đoạn trích>"]` (tin của bot: `[trả lời tin bạn gửi lúc ...]`)
  đứng TRƯỚC chữ người dùng, trong dòng của họ. Một hàm dùng chung cho lịch sử + lượt hiện tại + tin chen.
- Đoạn trích: tin gốc còn trong lịch sử (khớp `msg_id` cùng thread) thì lấy nội dung đó; không thì `quote.msg`,
  tin link lấy tiêu đề/URL trong `attach`, còn lại nhãn "[tin không có chữ]". Làm sạch: `locKyTuAn`, một dòng,
  nháy kép -> nháy đơn, trần 300 ký tự. Tên qua `tenNguoiGuiAnToan`.
- Người viết tin gốc ngoài allowlist (chế độ danh sách) -> ghi "(chưa xác minh)" sau tên.
- Persona: một câu giải thích thẻ trả lời - trả lời theo đúng tin được trích.

## Related Code Files
- Sửa: `src/zalo/zalo-message-parser.ts`, `src/zalo/record-incoming-message.ts`, `src/conversation/database.ts`,
  `src/conversation/history-store.ts`, `src/agent/batch-to-user-lines.ts`, `src/agent/history-to-model-messages.ts`,
  `src/agent/persona-prompt.ts`, `evals/run-eval.ts`, `evals/eval-case-type.ts`.
- Tạo: `src/zalo/zalo-reply-quote-in.ts` (đọc quote, thuần), `src/agent/reply-quote-line.ts` (dựng thẻ, thuần),
  test tương ứng, `evals/eval-cases-tra-loi-tin.ts`.

## Success Criteria
- Test: parser (có/không/hỏng/link), thẻ (một dòng, trần, ngoặc, nhãn chưa xác minh), lịch sử = lượt hiện tại.
- Eval: trả lời một thông báo cũ KHÔNG có trong lịch sử gửi model -> bot dùng đúng nội dung tin được trích.
  Chạy trên code cũ phải hỏng.

## Security
- Đoạn trích là chữ người khác viết: không giả được header dòng tin / nhãn (một dòng, nằm trong dòng người gửi,
  trong ngoặc kép, có tên người viết, có trần).
