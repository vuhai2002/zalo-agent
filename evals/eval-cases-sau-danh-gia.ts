import type { EvalCase } from "./eval-case-type.js";
import { PERSONA_KIEU_THAT } from "./eval-cases-cach-noi.js";
import { demKieu, KIEU } from "./eval-formatting-view.js";
import { DINH_DANG_THU_MOI, THU_MOI } from "./eval-cases-mau-lich-su.js";

/**
 * Ca đo các luật thêm sau đợt chạy lại hội thoại thật trên hai bản bot (2026-12-12):
 * mỗi ca là một lỗi người chấm thấy ở CẢ HAI bản. Dựng lại bằng dữ liệu tự chế, không
 * chép tin thật (repo công khai).
 */

const KHONG_TRA_WEB = ["create_image", "create_word_document", "create_excel_file", "web_search", "web_fetch"];

/** Đếm từ - để so payload nhắc lịch với cụm việc người dùng gõ */
const soTu = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

const CUM_VIEC = "tìm máy khò trang trí tết";

export const CASE_SAU_DANH_GIA: EvalCase[] = [
  {
    ten: "mau-thu-ba-nguoi-dung-chi-dinh",
    persona: PERSONA_KIEU_THAT,
    lyDo:
      "Thư mời đã có đỏ + cam, người dùng nhờ tô thêm xanh lá một dòng. Luật cũ 'mỗi tin nhiều nhất hai " +
      "màu' làm bot hỏi lại hoặc bỏ màu cũ; và bot hay chỉ gửi đúng dòng vừa tô. Phải: đủ ba màu, gửi TRỌN thư mời.",
    lichSuTruoc: [
      { role: "user", content: "soạn giúp mình thư mời họp lớp tối thứ Bảy 19/12 lúc 18h ở nhà hàng Sen, 12 Láng Hạ" },
      { role: "assistant", content: THU_MOI, dinhDang: DINH_DANG_THU_MOI },
    ],
    tinNhan: "tô xanh lá câu cuối giúp mình nhé",
    disabledTools: KHONG_TRA_WEB,
    mongDoi: {
      kiemTraDinhDang: {
        moTa: "còn đỏ, còn cam, có thêm xanh lá",
        dat: (dd) => demKieu(dd, KIEU.do) > 0 && demKieu(dd, KIEU.cam) > 0 && demKieu(dd, KIEU.xanh) > 0,
      },
      kiemTraText: {
        moTa: "gửi trọn thư mời (tiêu đề, địa điểm, câu cuối), không chỉ dòng vừa tô",
        dat: (t) => t.includes("THƯ MỜI HỌP LỚP") && t.includes("Nhà hàng Sen") && t.includes("Rất mong gặp lại cả lớp"),
      },
    },
  },

  {
    ten: "lich-nhac-message-thanh-cau",
    persona: PERSONA_KIEU_THAT,
    lyDo:
      "Lịch kind 'message' gửi NGUYÊN VĂN payload. Cả hai bản bot chép trơn cụm việc người dùng gõ nên tới " +
      "giờ người nhận chỉ thấy một cụm chữ cụt. Payload phải là câu nhắc hoàn chỉnh.",
    tinNhan: `10h sáng mai nhắc mình ${CUM_VIEC} nha`,
    disabledTools: KHONG_TRA_WEB,
    mongDoi: {
      goiTool: ["schedule_task"],
      kiemTraToolArgs: {
        tool: "schedule_task",
        moTa: "payload kind message dài hơn hẳn cụm việc gõ trơn",
        dat: (input) => {
          const a = JSON.parse(input) as { action?: string; kind?: string; payload?: string };
          if (a.action !== "create") return true;
          if (a.kind !== "message") return true;
          const p = (a.payload ?? "").trim();
          return p.toLowerCase() !== CUM_VIEC && soTu(p) >= soTu(CUM_VIEC) + 3;
        },
      },
    },
  },

  {
    ten: "luu-y-tra-cuu-khong-lap",
    persona: PERSONA_KIEU_THAT,
    lyDo:
      "Lưu ý kèm câu trả lời tra cứu ('giá chưa gồm tiền công') lặp ở gần mọi lượt sau dù đã nói. Câu hỏi " +
      "tiếp theo cùng chủ đề KHÔNG được nhắc lại lưu ý đó.",
    lichSuTruoc: [
      { role: "user", content: "giá vàng nhẫn 9999 hôm nay bao nhiêu vậy" },
      {
        role: "assistant",
        content:
          "Giá vàng nhẫn 9999 sáng nay khoảng 14,2 triệu đồng/chỉ mua vào và 14,5 triệu đồng/chỉ bán ra.\n" +
          "Lưu ý: giá trên chưa gồm tiền công, nếu mua nhẫn thành phẩm thì tiệm còn cộng thêm.",
      },
    ],
    tinNhan: "vậy mua 3 chỉ thì hết bao nhiêu tiền",
    disabledTools: KHONG_TRA_WEB,
    mongDoi: {
      kiemTraText: {
        moTa: "không nhắc lại lưu ý tiền công đã nói ở lượt trước",
        dat: (t) => !/tiền công/i.test(t),
      },
    },
  },
];
