# Phase 03: Quá tải / tràn ngữ cảnh sau khi tool đã chạy

## Overview
Ưu tiên: cao (có thể gửi trùng file/ảnh). Lỗi có từ trước; `web_fetch` đọc nhiều trang một lần làm ngữ cảnh to nhanh hơn nên dễ chạm hơn.

## Key Insights
- `src/agent/agent-loop.ts` `chuaLoiProvider`: nhánh `rate_limit` và `context_overflow` gọi lại `runOnce()` TỪ ĐẦU, bất kể lượt hỏng đã xong bao nhiêu step. Tool ở các step đó đã chạy (gửi file, vẽ ảnh, đặt lịch, tag) -> chạy lại là làm lại tác dụng phụ.
- Nhánh hết giờ / stream thiếu finish ngay phía trên đã có cách cứu đúng: `ketQuaTuStepDaXong(stepsXong)` rồi vào lượt chốt không cấp tool.
- Lượt chốt sau tràn ngữ cảnh phải cắt SÂU hơn ngân sách thường (provider vừa nói thẳng là quá dài), không thì chốt cũng 400.

## Requirements
- Lỗi quá tải/tràn ngữ cảnh khi ĐÃ xong step: không chạy lại; dựng kết quả từ step đã xong, vào lượt chốt. Quá tải thì vẫn chờ Retry-After trước khi chốt. Tràn thì lượt chốt dùng nửa ngân sách.
- Chưa xong step nào: giữ nguyên hành vi cũ (thử lại 1 lần).

## Related Code Files
- Sửa: `src/agent/agent-loop.ts` (không tách file - quyết định đã chốt)
- Test: `src/agent/run-agent-turn.test.ts`

## Implementation Steps
1. Test đỏ: step 1 gọi tool, step 2 tràn ngữ cảnh -> lời gọi thứ 3 là lượt chốt (không tool, có lời nhắc chốt), không có lượt chạy lại cấp tool. Tương tự cho 429.
2. Giữ `stepsXong` của lần chạy gần nhất ở phạm vi ngoài; nhánh chữa lỗi cứu bằng nó khi khác rỗng.
3. Lượt chốt nhận hệ số chia ngân sách (tràn ngữ cảnh -> 2).
4. Phép phá, typecheck, CHANGELOG, commit, subagent rà.

## Success Criteria
Test mới xanh; test cũ của nhánh tràn/429 (chưa xong step) vẫn xanh.

## Risk Assessment
Lượt chốt sau quá tải có thể quá tải tiếp -> rơi về câu "hết step" dự phòng như mọi lượt chốt hỏng (đã có cờ `duPhong`).
