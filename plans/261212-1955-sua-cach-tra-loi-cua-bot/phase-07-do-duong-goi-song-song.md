# Phase 07 - Đo đường mở khóa gọi song song, chỉ làm nếu đạt

**Trạng thái:** chưa. Phase ĐO TRƯỚC, quyết sau - không có kết quả đo đạt thì không ship.

## Bối cảnh

9Router `codex.js` (0.5.131 và 0.6.1): model "responses lite" (dòng GPT-6) bị ép `parallel_tool_calls=false`, TRỪ khi request có tool `{type:"web_search"}` (hosted). Đo 2026-12-11 bằng request thô: thêm tool đó thì GPT-6.2 gọi 4 tool trong một bước (bình thường 1), đổi lại +~4300 token prompt.

Đọc mã router thì thấy thêm hai rủi ro chưa đo:
1. Nhánh không-lite tự chèn `CODEX_DEFAULT_INSTRUCTIONS` khi `instructions` rỗng - bot gửi system prompt dạng message nên `instructions` luôn rỗng. Đó là bộ hướng dẫn của coding agent, có thể đổi giọng trả lời.
2. Model có thể tự dùng web search của nhà cung cấp: kết quả không qua lớp bọc nonce của bot, và không rõ router dịch `web_search_call` về chat-completions thế nào. Combo còn có thành viên Claude - chưa biết nhánh Claude làm gì với tool đó.

## Cách đo (không deploy, không đổi hành vi prod)

- Dựng qua chính đường gọi của bot (provider openai-compatible + `fetch` bọc chèn tool hosted), chạy bằng bộ eval (khóa của cấu hình dev, DB tạm, API Zalo giả).
- Đo: số tool call mỗi bước (ca nhiều link, ca nhiều phép tra), token prompt, có xuất hiện `web_search_call` / chữ lạ không, câu trả lời có đổi giọng (đọc tận mắt 3-5 ca persona), lượt rơi sang thành viên Claude có lỗi không.

## Quyết định

- Đạt cả: song song thật, không đổi giọng, không rò kết quả web chưa bọc, Claude không lỗi -> công tắc trên trang Cấu hình (mặc định TẮT), chỉ chèn khi request có tool function; ghi số đo vào docs.
- Trượt bất kỳ điểm nào -> KHÔNG làm; ghi số đo + lý do vào `docs/system-architecture.md` để lần nâng router sau đo lại. Phase 05 (tool nhận nhiều đầu vào) là lời giải chính, không phụ thuộc router.

## Kết quả đo (2026-12-12, router thật, combo `zagent-gpt-combo` -> gpt-6.2-sol)

| Ca | Không có tool hosted | Có `{type:"web_search"}` |
|---|---|---|
| Chat thường: token prompt | 2.199 | 6.553 (+4.354) |
| Chat thường: giọng | bình thường | không đổi rõ (1 mẫu) |
| Hai việc độc lập (đọc link + tìm kho tri thức) | 1 tool call | 2 tool call cùng bước |
| Hỏi giá vàng | (gọi tool của bot) | model TỰ dùng web search của nhà cung cấp, 23.227 token prompt, trả lời kèm link - không qua tool nào của bot |

**Quyết định: KHÔNG làm.** Trượt tiêu chí "không rò kết quả web chưa bọc": kết quả web của nhà cung cấp đi thẳng vào model, bỏ qua lớp bọc nonce chống prompt injection, bỏ qua cấu hình Brave trên dashboard, không hiện trong trace. Cộng +4.354 token mỗi request. Lời giải chính là tool nhận mảng (phase 05 + MCP riêng). Đo lại khi nâng 9Router (issue 5883).
