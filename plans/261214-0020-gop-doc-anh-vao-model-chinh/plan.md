# Gộp đọc ảnh vào model chính, xóa model phụ (sidecar)

Người dùng chốt 2026-12-14: xóa hẳn model phụ; model chính đọc được ảnh thì chỉ gửi ảnh + prompt. Kèm yêu cầu:
nhiều ảnh (chùm tới 50, nhiều chùm liền nhau), ảnh gửi dạng file (lớn hơn 8 MB, nén xuống được), hỏi tiếp
qua nhiều lượt không nạp lại vô ích (cache), PDF quét đọc song song có retry từng trang. Giữ ảnh 7 ngày.

## Số đo làm căn cứ

| Đo | Kết quả |
|---|---|
| Model chính đọc một mình vs mô tả + tool hai bản | 19s vs 37s; "Tĩnh" sai 5/5 vs đánh dấu 5/5 |
| Router khai vision | mọi model GPT `vision=true`; prod 18/18 lượt do `gpt-6.2-sol` |
| Token theo cỡ ảnh (dọc 3:4) | 768: 922; 1024: ~1.000; 1280: 1.441; 1536: 2.074; 2048: 3.687; 3072: 8.295 - KHÔNG có trần, ~850 điểm ảnh/token |
| Cỡ ảnh prod (98 ảnh gần nhất) | 46 ảnh cạnh dài > 2000px (3.700-5.800 token/ảnh); bộ ước hiện tính 700/ảnh - hụt ~5 lần |
| Router nhận request lớn | 30 ảnh 13,8 MB 18s; 60 ảnh 27,6 MB 25s; 120 ảnh 55,2 MB 45s - cả ba đếm đúng, đọc đúng ảnh cuối |
| Chùm ảnh (kho archive, 23.686 chùm) | 30-50 ảnh: 394 chùm; lớn nhất 51; 1.182 chùm có video; 57% tới lệch thứ tự |
| Khoảng tin đầu - tin cuối của một chùm | trung vị 0,3s; p90 3,2s; p99 24s (gộp tin hiện đợi 2,5s -> ~10% chùm bị cắt) |
| Ảnh gửi dạng file (archive) | 1.462 tệp: jpg 866, png 530, heic 51, tif 11, gif 3, webp 1; trung vị 2,5 MB, p90 12,3 MB, max 389 MB |
| Cache tiền tố có 5 ảnh, cùng khóa phiên | lượt 1: 0; nối thêm: 85%; cửa sổ trượt: 2.688 token |
| Prod giữa các lượt | trúng ~14.700 token = chỉ lời dặn + tool |
| Tool trả ẢNH về model qua router / PDF gửi thẳng | đều KHÔNG được |
| Đọc 5 trang A4 dày chữ | tuần tự 118s; gộp 1 lần gọi 112s; song song 24s; 10 trang song song 26s (10/10) |

## Lỗi đang có (phát hiện khi rà)

- Cụm > 32 tin: tin dư bị BỎ khỏi lượt (chỉ còn trong lịch sử) - chùm 50 ảnh chỉ đọc 32.
- Ảnh dạng file > 8 MB: tải hỏng -> ảnh mất âm thầm, lượt chỉ còn "(gửi ảnh, không kèm chữ)".
- heic/tif dạng file đi nhầm sang `doc_file` (không đọc được ảnh).
- Ước token ảnh hụt ~5 lần -> bộ cắt ngữ cảnh không đỡ được chùm lớn.
- Đọc PDF quét: không retry từng trang; render 5 trang xong mới đọc, nên tăng song song cũng chỉ tối đa 5.

## Phase

| Phase | Việc | Trạng thái |
|---|---|---|
| [01](phase-01-nhan-anh-chum-va-file.md) | Nhận ảnh: chuẩn hóa cỡ, ảnh dạng file lớn + heic, chùm ảnh đợi đủ không bỏ tấm nào | xong |
| [02](phase-02-anh-vao-luot-chi-model-chinh.md) | Ảnh chỉ qua model chính; từng tin như lịch sử; ảnh tin trả lời; ngân sách ảnh theo token | xong |
| [03](phase-03-cua-so-neo-de-trung-cache.md) | Cửa sổ lịch sử neo để ảnh cũ trúng cache | xong |
| [04](phase-04-xoa-tool-model-phu-va-ocr.md) | Xóa `read_image`, `chep_chu_anh`; OCR PDF bằng model chính, song song 8, retry từng trang | xong |
| [05](phase-05-dashboard-cau-hinh-db.md) | Dashboard, env, route, migration dọn dữ liệu model phụ | xong |
| [06](phase-06-eval-test-tai-lieu.md) | Eval nhiều ảnh nhiều lượt, đo cache prod, test, tài liệu | xong (đo cache trên prod sau deploy còn treo) |

## Rủi ro đã nhận

- Chép tên hiếm kém hơn (0/5 đúng "Tĩnh", trước 5/5 đánh dấu) - người dùng chấp nhận.
- Combo có thành viên mù không thấy được. Bằng chứng hiện tại: không.
- Ảnh thu về cạnh dài 1536: chữ rất nhỏ trong ảnh chụp cỡ lớn có thể mờ hơn bản gốc (đổi lại ~2.000 thay vì 3.700-8.300 token/ảnh).
- Một lượt nhận quá ngân sách ảnh (vd 3 chùm 50 ảnh cùng lúc): phần vượt không xem, bot nói rõ ảnh nào chưa xem.
