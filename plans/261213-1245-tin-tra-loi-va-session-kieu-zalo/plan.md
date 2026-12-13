# Bot thấy tin trả lời + trang Sessions hiện như Zalo

**Mục tiêu:** (1) bot thấy được người dùng đang TRẢ LỜI tin nào (kể cả tin từ nhiều ngày trước), đúng như người
đọc Zalo thấy; (2) trang Sessions trên dashboard hiện hội thoại như Zalo: ô trích dẫn, ảnh, thẻ tệp, video, tin
thoại, link, danh thiếp, định dạng màu. User duyệt 2026-12-13: "làm hết và làm thật kỹ".

**Khảo sát (2026-12-13):**
- zca-js gửi kèm `data.quote` (`TQuote`: ownerId, globalMsgId, msg, attach, fromD, ts) cho tin trả lời. Bộ đọc
  tin của bot (`zalo-message-parser.ts`) BỎ QUA khối này - bot thấy câu trả lời mà không biết trả lời tin nào.
- Trang Sessions chỉ nhận `content` (chữ trơn kèm thẻ `[tệp ...]`), không ảnh, không định dạng, không trích dẫn.
- Mẫu tham khảo: repo `zalo-archive-mcp` của chủ bot (MIT) - lưu `quote_msg_id`, tra tin gốc trong kho
  (`message-quote-preview.ts`), dòng cho model `trả lời tin #id "đầu tin"`, bộ khối hiển thị kiểu Zalo PC.
- Lưu trữ hiện tại (đo VPS): 68 MB tổng; byte tệp/video không chạm đĩa; tệp giữ 7 ngày, ảnh 7 ngày. Không đổi.

## Phases

| # | Phase | Trạng thái |
|---|---|---|
| 01 | [Bot thấy tin trả lời (quote)](phase-01-bot-thay-tin-tra-loi.md) | Đang làm |
| 02 | [Lưu dữ liệu hiển thị từng tin + API](phase-02-luu-du-lieu-hien-thi.md) | Chưa làm |
| 03 | [Trang Sessions kiểu Zalo](phase-03-session-kieu-zalo.md) | Chưa làm |
| 04 | Rà soát toàn cục, eval, full suite một lần, tài liệu, hỏi deploy | Chưa làm |

Mỗi phase: test + phép phá -> typecheck -> CHANGELOG -> commit -> subagent rà soát -> sửa.

## Quyết định thiết kế

- Trích dẫn lưu cột RIÊNG `messages.trich_dan` (JSON), KHÔNG nhét vào `content`: `verbatim_note` khớp nguyên văn
  trên `content`, tìm kiếm + dashboard cũng đọc nó (cùng lý do `dinh_dang`).
- Dòng cho model dựng bằng MỘT hàm dùng chung cho lịch sử, lượt hiện tại và tin chen (nếp `ghiChuTep`).
- Đoạn trích là chữ của người KHÁC (có thể người lạ): làm sạch một dòng, nháy kép -> nháy đơn, trần độ dài, kèm
  tên người viết; người viết ngoài allowlist (chế độ danh sách) thì ghi rõ chưa xác minh.
- Tin gốc còn trong lịch sử bot (khớp `msg_id`) thì lấy nội dung + người gửi từ đó; không thì dùng `quote.msg`.
- Dữ liệu hiển thị lưu cột `messages.hien_thi` (JSON) lúc ghi tin; tin cũ không có thì trang hiện chữ như cũ.
- Không lưu thêm byte nào ra đĩa (video, tệp vẫn chỉ trong RAM).
