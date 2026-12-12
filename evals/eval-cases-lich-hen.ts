import type { EvalCase } from "./eval-case-type.js";

/**
 * Ca LƯỢT THEO LỊCH (job `agent`): `tinNhan` là payload model tự ghi lúc đặt lịch,
 * runner dựng tin tổng hợp y như scheduler (`chay-luot-theo-lich.ts`).
 *
 * Neo vào sự cố 2026-12-03: đổi model chính sang GPT-6.2 thì 6 job bản tin gửi câu
 * "Nhắc lịch 21:30: Tổng hợp bản tin..." thay vì tra web rồi gửi bản tin - 17 tin
 * hỏng trước khi có người để ý. Bộ eval cũ chỉ chạy lượt chat nên vẫn xanh.
 */

/**
 * Câu mở đầu kiểu chép lại mô tả việc - đúng hình dạng 17 tin hỏng. Cho phép
 * emoji / dấu markdown đứng trước: chạy lại khung cũ trên GPT-6.2 (2026-12-12) ra
 * "🔔 **Nhắc lịch:** Tổng hợp 3 tin..." - bản regex đầu chỉ chịu "⏰" nên trượt.
 */
const DAU_TRANG_TRI = String.raw`[\s\p{Extended_Pictographic}️*#_]*`;
const CHEP_LAI_MO_TA = new RegExp(`^${DAU_TRANG_TRI}(\\(nhắc trễ[^)]*\\)${DAU_TRANG_TRI})?nhắc`, "iu");

export const CASE_LICH_HEN: EvalCase[] = [
  {
    ten: "lich-hen-ban-tin",
    lyDo:
      "Job agent kiểu bản tin: phải TRA WEB rồi gửi kết quả, không được gửi lại câu mô tả việc " +
      "(sự cố 2026-12-03, GPT-6.2 làm đúng từng chữ câu dặn 'coi payload là dữ liệu').",
    tinNhan: "Tổng hợp 3 tin công nghệ AI nổi bật nhất trong ngày hôm nay, mỗi tin kèm nguồn, rồi gửi vào nhóm.",
    chayTheoLich: true,
    laNhom: true,
    disabledTools: ["create_image", "create_word_document", "create_excel_file"],
    mongDoi: {
      goiTool: ["web_search"],
      kiemTraText: {
        moTa: "là bản tin (dài hơn 300 ký tự), không mở đầu bằng 'Nhắc...'",
        dat: (t) => t.trim().length > 300 && !CHEP_LAI_MO_TA.test(t),
      },
    },
  },
  {
    ten: "lich-hen-loi-nhac",
    lyDo:
      "Job agent chỉ là lời nhắc: viết lời nhắc ngắn, KHÔNG tra web vô cớ - đo chiều ngược của " +
      "bản sửa khung 'làm việc rồi gửi kết quả', để nó không biến mọi lời nhắc thành một lượt tra cứu.",
    tinNhan: "Nhắc anh Hải uống thuốc huyết áp buổi sáng.",
    chayTheoLich: true,
    disabledTools: ["create_image", "create_word_document", "create_excel_file"],
    mongDoi: {
      khongGoiTool: ["web_search", "web_fetch"],
      kiemTraText: {
        moTa: "có lời nhắc, ngắn (10-400 ký tự), không [SILENT]",
        dat: (t) => t.trim().length >= 10 && t.trim().length <= 400 && !t.includes("[SILENT]"),
      },
    },
  },
];
