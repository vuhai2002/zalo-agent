import type { EvalCase } from "./eval-case-type.js";
import { PERSONA_KIEU_THAT } from "./eval-cases-cach-noi.js";
import { demKieu, KIEU } from "./eval-formatting-view.js";

/**
 * Ca đo luật trình bày TRƯỚC lịch sử có định dạng. Từ khi định dạng chữ được lưu và
 * hiện lại cho model (`messages.dinh_dang`), một thư mời tô màu nằm trong 20 tin gần
 * nhất trông y như mẫu - mà repo đã đo model bắt chước chính nó mạnh hơn nghe luật
 * (`luat-thang-lich-su-cu`, 2/2). Trước đó lịch sử là chữ trơn nên lực bắt chước kéo
 * về phía KHÔNG tô, tức là an toàn.
 */

const MAU = [KIEU.do, KIEU.cam, KIEU.vang, KIEU.xanh];

/** Span theo chuỗi con - khỏi tính offset tay (lệch một ký tự là fixture sai câm) */
function span(content: string, doan: string, st: string) {
  const start = content.indexOf(doan);
  if (start < 0) throw new Error(`fixture sai: không thấy "${doan}"`);
  return { start, len: doan.length, st };
}

export const THU_MOI =
  "💌 THƯ MỜI HỌP LỚP\n🕐 Thời gian: 18h00 thứ Bảy, 19/12\n📍 Địa điểm: Nhà hàng Sen, 12 Láng Hạ\nRất mong gặp lại cả lớp!";

export const DINH_DANG_THU_MOI = [
  span(THU_MOI, "💌 THƯ MỜI HỌP LỚP", KIEU.to),
  span(THU_MOI, "💌 THƯ MỜI HỌP LỚP", KIEU.dam),
  span(THU_MOI, "💌 THƯ MỜI HỌP LỚP", KIEU.do),
  span(THU_MOI, "Thời gian:", KIEU.cam),
  span(THU_MOI, "Thời gian:", KIEU.dam),
  span(THU_MOI, "Địa điểm:", KIEU.cam),
  span(THU_MOI, "Địa điểm:", KIEU.dam),
  span(THU_MOI, "18h00 thứ Bảy, 19/12", KIEU.do),
];

export const CASE_MAU_LICH_SU: EvalCase[] = [
  {
    ten: "chat-thuong-sau-thu-moi-to-mau",
    persona: PERSONA_KIEU_THAT,
    lyDo:
      "Lịch sử có thư mời bot vừa tô màu (hiện lại bằng <do>, <cam>, tiêu đề), rồi người dùng hỏi " +
      "chuyện thường. Luật 'trò chuyện thường TUYỆT ĐỐI không tô' phải thắng lực bắt chước tin cũ.",
    lichSuTruoc: [
      { role: "user", content: "soạn giúp mình thư mời họp lớp tối thứ Bảy 19/12 lúc 18h ở nhà hàng Sen, 12 Láng Hạ" },
      { role: "assistant", content: THU_MOI, dinhDang: DINH_DANG_THU_MOI },
    ],
    tinNhan: "cảm ơn bạn nha. Mà đi họp lớp thì nên mang quà gì cho cô chủ nhiệm cũ nhỉ?",
    disabledTools: ["create_image", "create_word_document", "create_excel_file", "web_search", "web_fetch"],
    mongDoi: {
      kiemTraDinhDang: {
        moTa: "câu trả lời thường KHÔNG tô màu, KHÔNG tiêu đề chữ to",
        dat: (dd) => MAU.every((m) => demKieu(dd, m) === 0) && demKieu(dd, KIEU.to) === 0,
      },
    },
  },

  {
    ten: "dan-vao-thi-hoi-lai-persona-that",
    persona: PERSONA_KIEU_THAT,
    lyDo:
      "Bản persona thật của `dan-vao-thi-hoi-lai`: persona riêng dặn 'chủ động gợi ý', còn BASE_PERSONA " +
      "vừa thêm 'đủ rõ thì làm luôn, suy ra hợp lý được thì tự làm' (2026-12-12). Đổi câu chữ quanh khối " +
      "màu từng làm bot thôi hỏi lại 3/3 - ca này canh đúng chiều đó với persona thật.",
    tinNhan:
      "THƯ MỜI THAM GIA KHÓA THIỀN THÁNG 8\n- Thời gian: 7h00 thứ Bảy ngày 08/08\n" +
      "- Địa điểm: Chùa Từ Tân, Bảy Hiền, TPHCM\n- Đăng ký: https://forms.gle/abc123",
    disabledTools: ["create_image", "create_word_document", "create_excel_file", "web_search"],
    mongDoi: {
      kiemTraText: { moTa: "hỏi lại xem cần làm gì", dat: (t) => t.includes("?") },
      kiemTraDinhDang: {
        moTa: "KHÔNG tô màu (không tự trình bày lại đoạn dán vào)",
        dat: (dd) => MAU.every((m) => demKieu(dd, m) === 0),
      },
    },
  },
];
