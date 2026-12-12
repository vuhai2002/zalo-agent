# Phase 03 - Lưu và đọc định dạng chữ (màu, đậm, tiêu đề)

**Trạng thái:** chưa. **Tham khảo (chỉ đọc):** `zalo-archive-mcp/src/storage/message-text-styles.ts` (kiểm mã style), `src/mcp/zalo-styles-to-markup.ts` (dựng thẻ + tự kiểm đổi ngược).

## Nguyên nhân gốc

1. `deliver-chat-reply.ts:73` lưu `deliveredText` (đã bóc định dạng). Ca thật: lượt trước tiêu đề đỏ, nhãn cam; lượt sau "thêm xanh lá cho đoạn thơ, giữ nguyên màu gốc" -> chỉ còn xanh lá. Người dùng gõ lại 3 lần, model không có cách nào biết màu gốc.
2. Tin đến `webchat` + `action="rtf"`: parser lấy `title`, bỏ `params.styles`. "Tô màu như này" kèm thư mẫu = chữ trơn.

## Thiết kế

- Cột mới `messages.dinh_dang TEXT` (JSON `[{start,len,st}]`, mã Zalo), NULL khi không có. `content` GIỮ chữ trơn như cũ: dashboard, tìm kiếm, `verbatim_note` (so khớp nguyên văn), bộ tóm tắt không đổi gì.
- Tin đến: parser đọc `params.styles` của tin rtf, chỉ nhận mã đã biết (`b i u s`, 4 màu `c_db342e c_f27806 c_f7b503 c_15a85f`, `f_13 f_18 f_20`, `lst_1 lst_2`, `ind_10..50`), start/len là số nguyên trong chữ, trần 500 span. -> `ParsedMessage.dinhDang?` -> `ghiTinDenVaoHistory` ghi cột.
- Tin bot: `sendReplyInParts` trả thêm `deliveredStyles` (span của các đoạn ĐÃ gửi, cộng offset theo `"\n"` nối đoạn; đoạn bị gửi lại dạng trơn thì không tính span của nó). `deliverChatReply` và `scheduled-job-send` ghi cột. Kênh bot (`mangDinhDang:false`) tự rỗng.
- Đọc cho model: hàm thuần `chuCoDinhDang(text, styles): string` dựng lại ĐÚNG cú pháp bot đang viết (`**đậm**`, `*nghiêng*`, `~~gạch~~`, `<do> <cam> <vang> <xanh> <gach>`, dòng phủ trọn `f_18`/`f_20` -> `# `, `lst_1`/`lst_2` -> tiền tố "- " / "1. "). Thứ tự lồng ngoài -> trong: gạch chân, nghiêng, màu, gạch ngang, đậm (khớp thứ tự pass của `markdown-inline-styles.ts`). Bỏ thứ không biểu diễn được (màu lạ, cỡ nhỏ, thụt lề, cỡ chữ một phần dòng).
- TỰ KIỂM: chạy lại `markdownSangStyleZalo` trên chữ vừa dựng, phải ra đúng chữ (sau khi thêm tiền tố danh sách) và đúng tập kiểu trên từng ký tự. Không khớp -> trả chữ trơn (hành vi hôm nay). Không bao giờ đưa model một bản sai.
- Chỗ áp: `history-to-model-messages.ts` (cả user lẫn assistant) và dòng tin của lượt hiện tại / tin chen (`batch-to-user-lines.ts`). Áp TRƯỚC bước thụt dòng của `user-message-line.ts`.
- `KHOI_MAU_CHU` thêm 1 dòng: được bảo sửa một tin đã tô (thêm/đổi/bỏ màu một phần) thì giữ nguyên mọi màu và định dạng cũ ở chỗ không được nhắc tới - chép lại đúng thẻ của bản trước.

## File

- Tạo: `src/zalo/kieu-chu-zalo.ts` (kiểu + đọc tin rtf + cột JSON, +test), `src/zalo/dinh-dang-sang-cu-phap-bot.ts` (+test), `send-reply-delivered-styles.test.ts`, `luu-dinh-dang-lich-su.test.ts`.
- Sửa: `database.ts` (addColumnIfMissing), `history-store.ts` (ghi/đọc `dinhDang`), `zalo-message-parser.ts`, `record-incoming-message.ts`, `send-reply-in-parts.ts`, `deliver-chat-reply.ts`, `scheduled-job-send.ts`, `history-to-model-messages.ts`, `batch-to-user-lines.ts`, `persona-prompt.ts`, test liên quan.

## Test

- Đọc style: mã lạ bị bỏ, màu hex lạ bị bỏ, start âm / len 0 / vượt chữ bị cắt-bỏ, JSON hỏng -> rỗng, 600 span -> 500.
- Dựng cú pháp: đỏ+đậm lồng hai chiều, gạch chân ngoài màu, tiêu đề cả dòng, danh sách, emoji (cặp surrogate) trước span, chữ chứa `**` / `<do>` sẵn -> rơi về chữ trơn; MỌI ca khẳng định `markdownSangStyleZalo(ra)` khớp đầu vào (bất biến đổi ngược).
- `sendReplyInParts`: tin cắt 2 đoạn -> `deliveredStyles` của đoạn 2 cộng đúng offset; đoạn 2 hỏng -> chỉ span đoạn 1; đoạn bị gửi lại dạng trơn -> không span.
- Lịch sử: bot tô đỏ ở lượt 1 -> lượt 2 model thấy `<do>...</do>` (test qua `historyToModelMessages`); tin đến rtf -> dòng user có thẻ; `verbatim_note` khớp được với tin rtf như trước.
- Phép phá: bỏ bước tự kiểm -> ca chữ chứa `**` đỏ; bỏ ghi cột ở `deliverChatReply` -> ca lượt 2 đỏ.
