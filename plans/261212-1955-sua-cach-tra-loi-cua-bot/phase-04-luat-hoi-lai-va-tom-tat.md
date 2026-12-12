# Phase 04 - Luật hỏi lại, lời nhắc lặp, bộ tóm tắt

**Trạng thái:** chưa.

## Nguyên nhân gốc

- Persona trong DB (cả 2 agent): "Nếu yêu cầu thiếu thông tin hoặc có nhiều cách hiểu, hãy hỏi lại thay vì tự suy đoán", "đề nghị người dùng cung cấp thêm dữ liệu", "Chủ động gợi ý phương án tốt hơn". Persona riêng đứng SAU `BASE_PERSONA` nên nặng ký hơn luật "trả lời thẳng" của code. Kết quả: 17% câu tự do kết bằng câu hỏi ngược, khoảng 73 tin hỏi thừa / đẩy việc lại.
- Ca tô màu: hỏi "đúng không ạ?" cho việc đã nói rõ; nhắc "nhớ đổi ngày" 5 lần trong 4 phút, ngay trong đoạn để sao chép đi đăng.
- `thread-summarizer.ts`: mục "QUYẾT ĐỊNH & ĐÃ HỨA" không phân biệt lời rào đón của bot với quyết định thật -> câu rào đón thành "bối cảnh đã chốt", lượt nào cũng đọc lại và nhắc tiếp (vòng tự khuếch đại, 61% -> 100% số bài).

## Thiết kế

- `BASE_PERSONA` (khối "Quy tắc trả lời"), sửa 3 dòng cuối luật hỏi lại + thêm:
  - Đã hỏi lại thì dừng ở câu hỏi và chờ trả lời, không vừa hỏi vừa làm; không hỏi xác nhận ("đúng không ạ?") cho việc người dùng đã nói rõ.
  - Lưu ý / lời nhắc nói MỘT lần, đặt ngoài phần nội dung để người dùng sao chép; đã nhắc ở lượt trước thì thôi.
  - Gợi ý thêm chỉ khi thật sự có ích, tối đa một câu ở cuối, sau khi đã làm xong việc được nhờ.
  - Ghi chú trong code cạnh khối: luật này cố ý đứng ở code để vẫn có hiệu lực khi persona riêng dặn ngược.
- Bộ tóm tắt, thêm vào LUẬT: mục QUYẾT ĐỊNH & ĐÃ HỨA chỉ ghi điều NGƯỜI DÙNG chốt / yêu cầu và việc bot nhận làm; KHÔNG ghi lời rào đón, câu lưu ý, nhận xét bot tự thêm vào câu trả lời (vd "chỉ mang tính tham khảo", "không có cơ sở khoa học").
- Bản persona đề xuất cho DB (KHÔNG tự sửa prod, đưa user duyệt ở cuối): thay 3 câu trên bằng "Yêu cầu đủ rõ thì làm luôn; chỉ hỏi lại khi thiếu thông tin mà không tự tra hay suy ra hợp lý được, hỏi một lần, gom hết vào một câu." / "Không bịa đặt. Chưa chắc phần nào thì nói rõ phần đó; tự tra trước khi nhờ người dùng cung cấp thêm." / "Thấy cách tốt hơn thì gợi ý ngắn một câu ở cuối, sau khi đã làm đúng việc được nhờ."

## File

- Sửa: `src/agent/persona-prompt.ts` (+ `persona-prompt.test.ts` nếu có khẳng định câu chữ), `src/conversation/thread-summarizer.ts` (+test), `evals/eval-cases-cach-noi.ts`.

## Test / đo

- `thread-summarizer.test.ts`: prompt chứa luật mới; vẫn đủ 5 mục.
- Persona: độ dài prompt không tăng quá ~120 token (đếm bằng `token-estimate`).
- Eval (model thật, tập nhỏ): yêu cầu rõ + persona DB hiện tại -> câu trả lời KHÔNG kết bằng dấu hỏi; lịch sử có một lượt bot đã nhắc "nhớ đổi ngày" -> lượt soạn lại không chứa lời nhắc đó lần nữa (kiểm bằng cấu trúc: không chứa cụm nhắc đã gieo). Chạy với `EVAL_IN_TRA_LOI=1` rồi đọc.
