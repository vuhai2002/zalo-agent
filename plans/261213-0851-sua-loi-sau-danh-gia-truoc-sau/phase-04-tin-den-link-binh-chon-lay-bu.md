# Phase 04: Tin đến - link không kèm chữ, bình chọn và thẻ nhắc hẹn, lấy bù

## Overview
Ưu tiên: vừa. Ba lỗi ở đường nhận tin (`zalo-message-parser.ts`, `allowlist-filter.ts`, `offline-replay/`).

## Key Insights
1. Tin link (`chat.recommended` + `action = "recommened.link"`): parser đi nhánh chung `content.title ?? content.description`. `title` rỗng thì `??` không rơi sang `description` (chuỗi rỗng không phải null) -> chữ rỗng -> bị lọc "không có nội dung"; URL nằm ở `href` không ai đọc. `title = "undefined"` (chuỗi) thì bot nhận nguyên chữ "undefined". Kho lưu trữ đếm 210/1260 tin link từ 11/2026 dính. Luật đúng (đã kiểm ở kho lưu trữ của chủ): chữ của tin là `title` (chữ người gõ, có thể chứa link), rỗng/"undefined" thì lấy URL; chỉ nhận http(s).
2. Bình chọn (`group.poll`) và thẻ nhắc hẹn của nhóm (`chat.ecard` + `remind_topic`) bị bỏ hẳn cùng các thông báo hệ thống khác -> lịch sử mất câu hỏi bình chọn, tên/giờ hẹn; người dùng hỏi "chốt bình chọn chưa" thì bot không biết gì. Câu hỏi nằm ở `content.params.question`, mẫu câu ở `params.msg.vi`; giờ hẹn ở `params.actions[].data.data.startTime`.
3. Lấy bù (`tiep-nhan-tin-lay-bu.ts`): mọi tin self đều ghi nhận là "chủ đã trả lời tay" -> thông báo do chủ tạo (ghim, tạo bình chọn, cuộc gọi) làm bot bỏ trả lời khách.

## Requirements
- Tin link luôn ra chữ (chữ gõ hoặc URL); link không hợp lệ (vd `javascript:`) không thành chữ link.
- Bình chọn lúc TẠO/KHÓA và thẻ nhắc hẹn của nhóm: ghi vào lịch sử thành dòng có nhãn thông báo Zalo, KHÔNG trả lời (kể cả khi được @), không vào lượt agent. Bỏ phiếu/đổi phiếu: bỏ như cũ. Ghim, kết bạn, cuộc gọi, thẻ thông báo: bỏ như cũ.
- Lấy bù: tin self là thông báo hệ thống thì không ghi nhận là chủ đã trả lời.
- Chuỗi trong thông báo (câu hỏi bình chọn, tên hẹn) là chữ người khác đặt: làm sạch như tên người gửi, có trần độ dài.

## Related Code Files
- Tạo: `src/zalo/zalo-shared-link.ts` (+ test), `src/zalo/zalo-group-notice-history.ts` (+ test) - module thuần
- Sửa: `src/zalo/zalo-message-parser.ts`, `src/middleware/allowlist-filter.ts`, `src/zalo/offline-replay/tiep-nhan-tin-lay-bu.ts`
- Test: các file test của những module trên

## Implementation Steps
1. Module link + test (title rỗng, "undefined", có chữ kèm link, href lạ).
2. Module thông báo nhóm + test (tạo/khóa bình chọn, bỏ phiếu bị bỏ, thẻ nhắc hẹn, thẻ ecard khác bị bỏ).
3. Parser: dùng hai module; cờ "chỉ ghi lịch sử" trên tin thông báo có nội dung đáng giữ.
4. Allowlist: thông báo có cờ đó -> `recordOnly`; còn lại -> `skip` như cũ. Kiểm đường ghi lịch sử của `recordOnly` hoạt động cho cả chat riêng.
5. Lấy bù: chặn thông báo hệ thống ở nhánh self.
6. Phép phá, typecheck, CHANGELOG, commit, subagent rà.

## Security Considerations
Câu hỏi bình chọn và tên hẹn là chuỗi người lạ đặt, đi vào lịch sử như một dòng tin: dùng cùng lớp làm sạch + thụt dòng của dòng tin người dùng (`user-message-line.ts`), không chèn vào system prompt.
