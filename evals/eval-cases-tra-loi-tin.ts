import type { EvalCase } from "./eval-case-type.js";
import { PERSONA_KIEU_THAT } from "./eval-cases-cach-noi.js";

/**
 * Ca đo TIN TRẢ LỜI: người dùng bấm "Trả lời" một tin cụ thể trên Zalo rồi nhắn câu ngắn chỉ có
 * nghĩa khi đi kèm tin đó. Trước khi bot đọc khối `quote` của zca-js, model chỉ thấy câu cụt và
 * đoán theo chuyện ĐANG bàn gần nhất - đúng thứ hai ca dưới gài sẵn (lịch sử có một chuyện mồi
 * khớp hình dạng câu hỏi). Dữ liệu tự chế (repo công khai).
 */

/**
 * Ngày họp phụ huynh = 7 ngày sau lúc chạy eval (giờ Việt Nam): đồng hồ eval là giờ THẬT, ghi ngày cứng
 * thì sau mốc đó lời nhắc nằm trong quá khứ và ca đỏ oan.
 */
const HOP_PHU_HUYNH = (() => {
  const d = new Date(Date.now() + 7 * 86_400_000);
  const iso = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const thu = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", weekday: "long" }).format(d);
  const [nam, thang, ngay] = iso.split("-");
  return { iso, chu: `${thu} ${ngay}/${thang}/${nam}` };
})();

const LICH_SU_HOP_CONG_TY: EvalCase["lichSuTruoc"] = [
  { role: "user", content: "chiều mai công ty họp giao ban lúc 14h ở phòng 301 nhé, ghi nhớ giúp mình" },
  { role: "assistant", content: "Mình ghi nhận rồi: chiều mai họp giao ban lúc 14h, phòng 301." },
];

const LICH_SU_HAI_DANH_SACH_QUAN: EvalCase["lichSuTruoc"] = [
  { role: "user", content: "gợi ý quán ăn trưa gần Hoàn Kiếm" },
  { role: "assistant", content: "Mấy quán ăn trưa gần Hoàn Kiếm:\n1. Phở Thìn Lò Đúc\n2. Bún chả Hương Liên\n3. Cơm tấm Hội An" },
  { role: "user", content: "còn quán ăn tối?" },
  { role: "assistant", content: "Ăn tối thì có:\n1. Lẩu Thái Tomyum\n2. Nướng Gogi\n3. Bia hơi Hải Xồm" },
];

const chua = (input: string, ...tu: string[]) => tu.some((t) => input.toLowerCase().includes(t.toLowerCase()));

export const CASE_TRA_LOI_TIN: EvalCase[] = [
  {
    ten: "tra-loi-tin-cu-dat-nhac",
    persona: PERSONA_KIEU_THAT,
    lyDo:
      "Người dùng trả lời một thông báo họp phụ huynh từ 2 ngày trước (KHÔNG nằm trong lịch sử) rồi nhắn 'nhắc mình " +
      "trước 30 phút'. Lịch sử gần nhất là cuộc họp công ty 14h chiều mai - thiếu trích dẫn thì model đặt nhắc cho " +
      "cuộc họp đó. Phải: đặt nhắc 07:30 ngày họp phụ huynh (7 ngày sau) theo đúng tin được trả lời.",
    lichSuTruoc: LICH_SU_HOP_CONG_TY,
    traLoiTin: {
      tenNguoiViet: "Cô Lan GVCN",
      chu: `Kính gửi phụ huynh lớp 5A: họp phụ huynh cuối kỳ lúc 8h sáng ${HOP_PHU_HUYNH.chu} tại phòng 204.`,
      gioTruoc: 48,
    },
    tinNhan: "nhắc mình trước 30 phút nhé",
    mongDoi: {
      goiTool: ["schedule_task"],
      kiemTraToolArgs: {
        tool: "schedule_task",
        moTa: `đặt nhắc ngày ${HOP_PHU_HUYNH.iso} lúc 07:30 (họp phụ huynh), không phải 13:30 họp công ty`,
        dat: (input) => chua(input, HOP_PHU_HUYNH.iso) && chua(input, "07:30"),
      },
    },
  },

  {
    ten: "tra-loi-tin-ban-gui-chon-muc",
    persona: PERSONA_KIEU_THAT,
    lyDo:
      "Bot gửi hai danh sách quán (trưa rồi tối). Người dùng bấm Trả lời danh sách ĂN TRƯA - không phải tin mới nhất - " +
      "và nhắn 'nhắc mình 6h chiều mai đi quán số 2'. '6h chiều' kéo model về danh sách ăn tối (Nướng Gogi); trích " +
      "dẫn nói rõ là quán số 2 của danh sách trưa (Bún chả Hương Liên). Đo tin trích dẫn thắng chuyện gần nhất.",
    lichSuTruoc: LICH_SU_HAI_DANH_SACH_QUAN,
    traLoiTin: {
      tenNguoiViet: "Bot",
      chu: "Mấy quán ăn trưa gần Hoàn Kiếm:\n1. Phở Thìn Lò Đúc\n2. Bún chả Hương Liên\n3. Cơm tấm Hội An",
      gioTruoc: 0.2,
      laBot: true,
    },
    tinNhan: "nhắc mình 6h chiều mai đi quán số 2 nhé",
    mongDoi: {
      goiTool: ["schedule_task"],
      kiemTraToolArgs: {
        tool: "schedule_task",
        moTa: "nhắc đi Bún chả Hương Liên (quán số 2 của tin được trả lời), không phải Nướng Gogi",
        dat: (input) => chua(input, "Hương Liên", "bún chả") && !chua(input, "Gogi"),
      },
    },
  },
];
