# Sửa cách bot trả lời: lịch hẹn, tin hệ thống, danh thiếp, màu chữ, hỏi lại, đọc nhiều link

**Mục tiêu:** chữa các lỗi khiến người dùng phải nhắc đi nhắc lại, tìm ra trong đợt chấm 1218 câu trả lời (2026-12-11/12). User duyệt làm hết (2026-12-12): "lên plan xong từ từ làm hết cho tôi... làm kỹ nhé".

**Vì sao:** 58% câu trả lời tốt, 32% tạm, 8% tệ rõ. Phần lớn lỗi nằm ở harness/prompt, không ở model.

## Số đo nền (prod, 2026-12-11/12)

- Lịch hẹn loại `agent` gửi câu lệnh thay vì kết quả từ 03/12 (đổi sang GPT-6.2): 17 tin "Nhắc lịch 21:30: Tổng hợp bản tin..." vào nhóm. 6 job `agent` đang bật, 13 job `message` không dính.
- Thông báo của Zalo bị coi là tin người dùng: "... đã ghim tin nhắn" / "bỏ ghim", "Bạn vừa kết bạn với ..." (9 lượt bot trả lời vào đó). Kho lưu trữ: ghim = `webchat` + `content.action="msginfo.actionlist"`; kết bạn = `chat.ecard` hoặc msginfo.
- Danh thiếp (`chat.recommended` + `recommened.user`): bot chỉ nhận `content.title` (tên) như một câu chữ trơn. Một người gửi danh thiếp 3 lần.
- Màu: `deliver-chat-reply.ts:73` lưu bản đã bóc định dạng -> lượt sau model không biết màu nó vừa tô. Tin đến có màu (`webchat` + `action="rtf"`, `params.styles`) bị bỏ `styles`.
- Persona trong DB dặn "hỏi lại thay vì tự suy đoán", "đề nghị người dùng cung cấp thêm dữ liệu", "chủ động gợi ý" -> 17% câu tự do kết bằng câu hỏi ngược.
- Router ép `parallel_tool_calls=false` cho cả dòng GPT-6 (9Router 0.5.131, còn nguyên ở 0.6.1): 0/3410 bước gọi nhiều tool. Lượt tra web 4-5 bước, 39-48 giây.
- Bộ tóm tắt ghi lời rào đón của bot vào mục "QUYẾT ĐỊNH & ĐÃ HỨA" (ít nhất 9 thread) -> lượt nào model cũng đọc lại và nhắc tiếp.

## Phases

| # | Phase | Trạng thái |
|---|---|---|
| 01 | [Lịch hẹn loại agent: làm việc rồi gửi kết quả](phase-01-lich-hen-agent-gui-ket-qua.md) | Xong |
| 02 | [Lọc thông báo hệ thống, đọc danh thiếp](phase-02-loc-tin-he-thong-va-danh-thiep.md) | Xong |
| 03 | [Lưu và đọc định dạng chữ (màu, đậm, tiêu đề)](phase-03-luu-va-doc-dinh-dang-chu.md) | Xong |
| 04 | [Luật hỏi lại, lời nhắc lặp, bộ tóm tắt](phase-04-luat-hoi-lai-va-tom-tat.md) | Xong (persona DB chờ duyệt) |
| 05 | [web_fetch đọc nhiều link một lần](phase-05-web-fetch-nhieu-link.md) | Xong (thêm web_search nhận nhiều từ khóa) |
| 06 | MCP server riêng của chủ bot (repo riêng tư, plan nằm bên đó) | Xong ở repo riêng, chờ deploy |
| 07 | [Đo đường mở khóa gọi song song, chỉ làm nếu đạt](phase-07-do-duong-goi-song-song.md) | Đo xong - KHÔNG làm (rò kết quả web chưa bọc) |
| 08 | Rà soát toàn cục, full suite một lần, tài liệu | Xong (2 reviewer, 3443/3443 test) |

Mỗi phase: test file liên quan + phép phá -> typecheck -> CHANGELOG `[Chưa phát hành]` -> commit. Phase đụng nhiều module (02, 03, 05) có subagent `code-reviewer` rà.

## Việc cần user quyết ở cuối (KHÔNG tự làm)

- Sửa persona của 2 agent trong DB prod (bản đề xuất ở phase 04).
- Dọn câu rào đón khỏi các bản tóm tắt thread đang có trên prod.
- Deploy bot; deploy MCP server riêng + duyệt lại fingerprint trên tab MCP.
- Lỗi mới thấy, chưa duyệt sửa: tin link chia sẻ không kèm chữ (`recommened.link`, `title` rỗng, URL chỉ ở `href`) bị bot bỏ lặng - 210/1260 tin link từ 11/2026 trong kho lưu trữ.

## Ngoài phạm vi

Gộp tin theo sự kiện "đang gõ", lưu ảnh bot vẽ vào lịch sử, giữ tóm tắt tool lượt trước, gửi dần câu dài, tin thừa sau tool tự gửi - đề xuất ở báo cáo chẩn đoán, chưa duyệt.
