# Sửa các lỗi còn lại sau đợt đánh giá trước/sau

**Mục tiêu:** chữa nốt các lỗi lộ ra khi chạy lại hội thoại thật trên hai bản bot (trước/sau đợt sửa `261212-1955`). User duyệt 2026-12-13: "Sửa hết tất cả các lỗi còn lại đi... theo lộ trình bạn liệt kê".

**Số đo nền (2026-12-12):** 24 kịch bản rút từ hội thoại thật, mỗi bản 3-6 lượt, chấm mù: bản sau tốt hơn 16, ngang 7, kém 1 (nhẹ). Dữ liệu đánh giá chứa tin nhắn thật nên để ngoài repo.

## Phases

| # | Phase | Trạng thái |
|---|---|---|
| 01 | [Dòng kẻ toàn dấu gạch bị nuốt khi đổi sang định dạng Zalo](phase-01-dong-ke-gach-ngang.md) | Chưa làm |
| 02 | [Luật prompt: màu do người dùng chỉ định, gửi trọn bản khi sửa, lưu ý lặp, câu nhắc lịch, mô tả tool](phase-02-luat-prompt-con-lai.md) | Chưa làm |
| 03 | [Quá tải/tràn ngữ cảnh sau khi tool đã chạy: cứu bằng step đã xong](phase-03-loi-provider-sau-khi-tool-da-chay.md) | Chưa làm |
| 04 | [Tin đến: link không kèm chữ, bình chọn và thẻ nhắc hẹn, lấy bù](phase-04-tin-den-link-binh-chon-lay-bu.md) | Chưa làm |
| 05 | [Trả lời hai lần khi người dùng nhắn hai tin liền](phase-05-tra-loi-kep-hai-tin-lien.md) | Đang điều tra |
| 06 | MCP server riêng của chủ bot: dòng trùng bị router gộp, tra một cặp, dòng chân (repo riêng tư, plan nằm bên đó) | Chưa làm |
| 07 | Đo lại trước/sau, rà soát toàn cục, full suite một lần, tài liệu | Chưa làm |

Mỗi phase: test file liên quan + phép phá -> typecheck -> CHANGELOG `[Chưa phát hành]` -> commit. Phase đụng nhiều module (03, 04, 05) có subagent `code-reviewer` rà.

## Quyết định đã chọn thay user (nêu lại lúc báo cáo)

- Lấy bù tin lỡ: thông báo hệ thống do chính chủ tạo (ghim, bình chọn, CẢ cuộc gọi đi) KHÔNG tính là "chủ đã trả lời tay". Lý do: lỡ một khách là kết cục tệ hơn bot trả lời một thread chủ đã gọi điện xử lý.
- Bình chọn: chỉ ghi lúc TẠO và KHÓA (không ghi từng lượt bỏ phiếu - tràn lịch sử). Thẻ nhắc hẹn của nhóm: ghi. Ghim, kết bạn, cuộc gọi, thẻ thông báo: vẫn bỏ như cũ.
- Lỗi dòng rác do router gộp dòng trùng: sửa ở MCP server (mỗi dòng khác nhau), KHÔNG tắt Token saver của router (cài đặt toàn cục, ảnh hưởng mọi app).

## Không sửa (có lý do)

- "Chèn nhắc ngày không ai nhờ": do đồng hồ phiên đo (12/12) lệch ngày trong tin gốc; bot báo ngày đã qua MỘT lần, đúng luật "vấn đề mới thì vẫn nói".
- Link `[tên](url)` thô: bộ chuyển đã đổi sang "tên (url)"; thứ thấy là chữ thô trước khi chuyển của công cụ đo.
- Lượt đơn giản tốn thêm ~1,5k token (prompt dài hơn); lượt nhiều tool rẻ hơn nhiều - chấp nhận.

## Việc cần user quyết ở cuối (KHÔNG tự làm)

- Sửa persona 2 agent trong DB prod (đề xuất ở `261212-1955-.../phase-04`); dọn câu rào đón khỏi tóm tắt thread prod.
- Push + deploy bot; deploy MCP server riêng + duyệt lại fingerprint.
