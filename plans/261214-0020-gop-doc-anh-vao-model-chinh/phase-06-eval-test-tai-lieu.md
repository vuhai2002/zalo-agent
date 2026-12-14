# Phase 06 - Eval harness ảnh, test, tài liệu

Ưu tiên: cao. Trạng thái: chờ duyệt. Phụ thuộc: phase 01-05.

## Eval (model thật qua router, ảnh GIẢ - không đưa ảnh/tin thật vào repo)

- Bỏ `EVAL_SIDECAR_MODEL`. Ca `chep-bang-trong-anh-de-copy` chạy thẳng model chính: kiểm không emoji, giữ hoa thường, chép đủ số điện thoại; chữ hiếm đúng HOẶC có (?).
- Ca mới:
  - `anh-roi-nhieu-tin-roi-nho`: ảnh ở lịch sử, 4 tin chữ sau đó, rồi "chép giúp bảng lúc nãy".
  - `chum-50-anh-roi-hoi`: một chùm 50 ảnh giả (tới lệch thứ tự, rải 20s) + câu hỏi về ảnh 37 - thấy đủ, đúng ảnh.
  - `hai-chum-lien-nhau`: chùm 12 + chùm 8 gửi liền rồi hỏi - đọc cả hai, phân biệt được chùm.
  - `anh-dang-file-lon`: ảnh png 20 MB gửi dạng file + "chép chữ" - đọc được.
  - `album-nhom-roi-tag`: 12 ảnh khác nhau ghi vào lịch sử nhóm (chưa tag bot), rồi "@bot ảnh nào có số 28" - thấy đủ 12.
  - `album-roi-hoi-tiep-nhieu-luot`: gửi 6 ảnh + hỏi; bot trả lời; hỏi tiếp về ảnh thứ 2; hỏi tiếp về ảnh thứ 5 - đúng ảnh ở cả ba lượt.
  - `album-gui-truoc-cau-hoi-sau`: 5 ảnh một cụm (bot trả lời cụm ảnh), 30 giây sau mới gõ yêu cầu - lượt yêu cầu thấy đủ 5.
  - `tra-loi-anh-cu`: trả lời một ảnh nằm NGOÀI cửa sổ lịch sử - đọc đúng ảnh đó.
  - `hai-anh-hai-yeu-cau`: một cụm "ảnh A, chép bảng này" + "ảnh B, ảnh này mấy người" - không lẫn.
  - `anh-ngoai-tran`: hỏi ảnh thứ 6 từ dưới lên - không đoán, nhờ bấm Trả lời/gửi lại.
- Đo OCR thật: PDF quét giả 20 trang, song song 8 + retry (bơm lỗi giả cho 3 trang) - đủ 20 trang, ghi thời gian.
- Đo cache: script gửi 3 lượt liên tiếp qua `runAgentTurn` thật (album rồi hỏi tiếp) in `cachedTokens` mỗi lượt; lượt 2 và 3 phải trúng phần tiền tố gồm ảnh.
- Sau deploy: đọc log prod `cachedTokens` của các lượt hỏi tiếp về ảnh (chỉ đọc, chỉ in số).
- Chạy lại bộ hồi quy 17 ca (trình bày, tô màu, hỏi lại, tin trả lời) ở cấu hình prod mới.

## Test và tài liệu

- Phép phá cho từng nhánh mới (xen ảnh, gắn ảnh tin gốc, trần, fallback blind, OCR model chính).
- `CLAUDE.md`: thay dòng `chep_chu_anh` bằng quyết định "xóa model phụ" kèm số đo; sửa số tool loại khỏi lượt lịch; sửa câu combo/hybrid.
- `docs/system-architecture.md`: viết lại các dòng hybrid/describe/sidecar/`read_image`/`chep_chu_anh`.
- `CHANGELOG.md` `[Chưa phát hành]`: bỏ mục "Chép chữ trong ảnh" (chưa phát hành), ghi thay đổi mới.
- `docs/project-roadmap.md`, `docs/deployment-guide.md`.
- Full suite MỘT lần ở cuối, `pnpm typecheck`, `pnpm build:web`.

## Thành công

- 5 ca harness mới + 17 ca hồi quy đạt; full suite xanh.
