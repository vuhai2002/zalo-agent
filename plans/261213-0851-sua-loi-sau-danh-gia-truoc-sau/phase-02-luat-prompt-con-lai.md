# Phase 02: Luật prompt còn lại

## Overview
Ưu tiên: cao. Năm chỗ prompt/mô tả tool khiến người dùng phải nhắn lại, thấy trong đợt đánh giá.

## Key Insights
1. `persona-prompt.ts` KHOI_MAU_CHU: "Mỗi tin nhiều nhất hai màu" thắng cả khi người dùng chỉ định màu thứ ba -> bot hỏi lại hoặc từ chối lệnh rõ (ca thật cần đỏ + cam + xanh).
2. Thêm màu cho một phần tin đã soạn thì bot chỉ gửi đoạn vừa tô (3/5 ca tô màu), người dùng phải xin cả bài.
3. Luật "lời nhắc nói MỘT lần" chỉ nhắm lời nhắc kiểu "nhớ đổi ngày"; lưu ý gắn kèm câu trả lời tra cứu ("giá chưa gồm tiền công", "kiểm tra tên sân bay trên vé") vẫn lặp ở gần mọi lượt (cả hai bản).
4. Lịch kind `message` gửi NGUYÊN VĂN payload, mà model chép trơn cụm việc người dùng gõ ("tìm máy khò trang trí tết") - người nhận thấy một cụm chữ cụt thay vì câu nhắc (cả hai bản, giống bot thật).
5. Mô tả catalog của `web_search` ("... DuckDuckGo luôn đứng cuối") là chữ cho người vận hành nhưng đi vào system prompt (`persona-prompt.ts:114`).
6. Tool tạo file tự gửi file kèm lời nhắn, rồi câu trả lời cuối nói lại gần y hệt -> người dùng nhận hai tin cùng ý.

## Requirements
- Luật màu: tiết chế chỉ áp khi bot tự chọn màu; màu người dùng chỉ định thì làm đúng.
- Sửa một tin đã soạn thì gửi lại TRỌN bản đã sửa.
- Lưu ý/khuyến cáo đã nói ở lượt trước thì không lặp, trừ khi có vấn đề mới hoặc người dùng hỏi tới.
- Payload kind `message` là câu nhắc hoàn chỉnh gửi người nhận.
- Mô tả catalog chỉ nói điều model cần biết.
- Không lặp lại lời nhắn đã đi kèm file.
- Không thêm ví dụ cụ thể để model chép nguyên văn (bài học `create-image-tool-description.ts`).

## Related Code Files
- Sửa: `src/agent/persona-prompt.ts`, `src/agent/tools/schedule-task-tool-description.ts`, `src/agent/tools/tool-catalog-read.ts`, `src/agent/persona-tool-rules.ts`
- Test: `src/agent/persona-prompt.test.ts`, `src/agent/tools/schedule-task-tool.test.ts`, `src/agent/persona-tool-rules.test.ts`
- Eval: thêm ca vào `evals/` (màu thứ ba do người dùng chỉ định, sửa thì gửi trọn bản, lịch nhắc kind message, lưu ý không lặp)

## Implementation Steps
1. Đọc nguyên văn từng khối luật; sửa câu chữ tối thiểu.
2. Test khẳng định câu luật có mặt (đúng kiểu test hiện có).
3. Eval model thật cho từng luật, chạy cả prompt cũ để biết luật mới có tác dụng không (ghi số).
4. Typecheck, CHANGELOG, commit.

## Success Criteria
Eval mới xanh trên combo thật; eval cũ liên quan (cach-noi, mau-lich-su, lich-hen) vẫn xanh.

## Risk Assessment
Prompt dài thêm vài dòng. Luật "gửi trọn bản" có thể làm tin dài - chỉ áp cho tin đã soạn (thư mời, thông báo), không áp cho trả lời thường.
