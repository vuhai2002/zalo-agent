# Phase 05: Trả lời hai lần khi người dùng nhắn hai tin liền

## Overview
Ưu tiên: cao. Người dùng nhắn tin thứ hai trong lúc bot đang viết thì nhận HAI câu trả lời: câu đầu chỉ đáp tin thứ nhất (thường là câu hỏi lại), câu sau làm lại theo cả hai tin.

## Key Insights (điều tra prod 30 ngày, chỉ đọc)
- 49 ca, đều chat 1-1; 24 câu đầu kết bằng "?". Không phải hồi quy: trải đều cả tháng.
- 0 ca do thời gian gộp tin: hai tin cách nhau <= 2,5 giây đều đã gộp được (201 cặp). Khoảng cách giữa hai tin trải 3-69 giây (trung vị 11,5) - tăng `MESSAGE_BATCH_DEBOUNCE_MS` lên 8 giây chỉ cứu 20/49 mà làm chậm mọi lượt thêm 5,5 giây.
- Gốc: tin chen chỉ được chèn ở RANH GIỚI STEP (`prepareStep`); step chỉ có chữ là step cuối, sau nó không còn ranh giới nào. 56% lượt chat chỉ có một step. Tin tới trong step đó đỗ lại trong hàng gộp rồi chạy thành lượt mới ngay khi lượt trước nhả khóa.
- Phụ: `layTinDangDo` trả rỗng khi cụm tin còn đang gõ dở (timer gộp chưa hết) - bỏ lỡ tin tới vài giây trước khi lượt kết thúc.

## Requirements
- Sau bước cuối, trước khi gửi: kiểm hàng chờ của đúng người gửi; cụm tin đang gõ dở thì chờ nốt (tối đa một nhịp gộp + 0,5 giây).
- Có tin mới: chưa gửi bản nháp; đưa bản nháp vào ngữ cảnh như câu trả lời dở của chính mình, chạy thêm một lần (qua đủ mọi nhánh chữa lỗi, lượt chốt) với tin mới mang nhãn tin chen.
- Trần 2 lần nối. Lần nối hỏng / ra câu dự phòng thì gửi bản nháp VÀ trả tin mới về hàng chờ (`layTinDangDoKemTraLai`) để nó thành lượt riêng - tệ nhất cũng như cũ. Lần nối ra chữ rỗng (chỉ thả cảm xúc) thì gửi bản nháp.
- Lần nối mang nhãn "bản nháp ngay trên CHƯA được gửi" (`NHAN_BAN_NHAP_CHUA_GUI`) - rà soát tái hiện: thiếu nhãn thì tin mới kiểu "cảm ơn" làm mất nội dung bản nháp.
- Lượt theo lịch không có hàng chờ - không kiểm.
- Không quay lại xếp hàng batch (quyết định đã chốt).

## Related Code Files
- `src/agent/agent-loop.ts`: phần đuôi tách thành `hoanThanhMotLan`, vòng nối sau bước cuối, `daLamTruoc` nằm ngoài `messages` (giữ bất biến câu hỏi là phần tử cuối cho `runWrapUp`).
- `src/middleware/message-batcher.ts`: `choHetGoDo`.
- `src/zalo/message-turn-processor.ts`: `layTinChen({ choGoXong })`.
- Test: `run-agent-turn.test.ts`, `message-batcher.test.ts`, `message-turn-injection.test.ts` (tích hợp với hàng gộp thật).

## Đánh đổi
- Ca trúng (khoảng 4% lượt) tốn thêm một lần gọi model; người dùng chờ câu đầu lâu hơn nhưng chỉ nhận một câu đúng ý.
- Lần nối chỉ thấy CHỮ của bản nháp, không thấy tool call/kết quả của nó - nhãn tin chen dặn "đừng làm lại thứ đã xong".
- Tin tới sau lần kiểm cuối (lúc đang gửi, cửa sổ ~1,7 giây) vẫn thành lượt mới: 3/49 ca, chấp nhận.

## Status
Xong. Kèm sửa lỗi rà soát phase 03: step hỏng giữa stream (`finishReason: "error"`) không còn được tính là step đã xong (trước đó cứu ra câu rỗng - cả nhánh "stream thiếu finish" có từ trước).
