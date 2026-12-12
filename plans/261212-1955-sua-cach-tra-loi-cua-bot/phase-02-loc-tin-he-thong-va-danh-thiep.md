# Phase 02 - Lọc thông báo hệ thống, đọc danh thiếp

**Trạng thái:** chưa. **Tham khảo (chỉ đọc):** `zalo-archive-mcp/src/storage/unreplied-thread-queries.ts` (`NOT_CONVERSATION`), `src/archive/zalo-system-notice.ts`, `src/archive/zalo-contact-card.ts`.

## Số đo (kho lưu trữ, đếm loại tin)

`chat.recommended` + `recommened.calltime` 17158, `recommened.misscall` 10417, `recommened.groupcall` 28; `chat.list.action` 1319; `chat.webcontent` 946 (+ `.v2` 8); `msginfo.actionlist` 396; `chat.ecard` 263; `group.poll` 242; `recommened.user` (danh thiếp) 2298.

## Thiết kế

- Parser gắn cờ `ParsedMessage.thongBaoHeThong?: true` cho: `webchat` có `content.action = "msginfo.actionlist"` (ghim, bỏ ghim, xin vào nhóm, xác nhận lịch hẹn), `chat.ecard` (kết bạn, sinh nhật, nhắc hẹn của nhóm), `group.poll`, `chat.list.action`, `chat.webcontent*`, `chat.recommended` với action `recommened.misscall` / `recommened.calltime` / `recommened.groupcall`.
- `shouldRespond` bỏ tin có cờ NGAY sau nhánh `isSelf`, `record: false` (không ghi lịch sử, không gọi LLM) - chạy chung cho tin trực tiếp lẫn tin lấy bù vì cùng qua `nhanVaGhiTinDen`.
- Danh thiếp (`chat.recommended` + `recommened.user`): chữ của tin thành thẻ `[danh thiếp "Tên" - số điện thoại 09...]`, thiếu số thì `[danh thiếp "Tên", không kèm số điện thoại]`. Tên làm sạch như tên người gửi rồi JSON-quote (chuỗi người lạ, nằm TRONG dòng của người gửi). SĐT chỉ nhận `^[+\d][\d .-]{5,}$` từ `description` (JSON). Không đưa uid (model không dùng được vào việc gì).
- Không đụng `recommened.link` ở phase này (lỗi `title` rỗng chờ user duyệt).

## File

- Sửa: `src/zalo/zalo-message-parser.ts` (gọi helper), `src/middleware/allowlist-filter.ts`, test của hai file.
- Tạo: `src/zalo/zalo-system-notice.ts` (`laThongBaoHeThong(msgType, content): boolean`), `src/zalo/zalo-contact-card.ts` (`theDanhThiep(content): string | null`) + test mỗi file.

## Test

- Mỗi loại trong danh sách -> `thongBaoHeThong === true`; `webchat` chuỗi thường, `webchat` rtf, `chat.photo`, `chat.voice`, `share.file`, `recommened.link`, `recommened.user` -> không có cờ.
- `shouldRespond` với tin có cờ (kể cả nhóm có mention, kể cả account passive listen) -> `respond:false, record:false`.
- Danh thiếp: có số / không số / số rác / tên chứa `"` và xuống dòng / `description` không phải JSON / `params` không phải dãy số -> rơi về hành vi cũ.
- Router: tin hệ thống không thành dòng `messages` (test router có sẵn).
- Phép phá: bỏ nhánh lọc trong `shouldRespond` -> đỏ; bỏ một loại khỏi danh sách -> đỏ đúng ca đó.
