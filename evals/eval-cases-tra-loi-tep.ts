import type { EvalCase } from "./eval-case-type.js";
import { PERSONA_KIEU_THAT } from "./eval-cases-cach-noi.js";

/**
 * Ca đo TRẢ LỜI MỘT TỆP / VIDEO CŨ: người dùng bấm "Trả lời" một tệp không phải tệp mới nhất rồi nhắn
 * "tóm tắt cái này" / "chép lời video này". Tool đọc tệp và tool nghe đánh số từ MỚI NHẤT; số 0 (hoặc bỏ
 * trống) thì tool tự lấy mục của tin được trả lời (tra thẳng theo dòng tin gốc). Câu hỏi các ca này đo: model
 * thật có chọn mục đó (số 0) không, hay tự điền "1" (tệp mới nhất) - điền thì đọc nhầm tệp mà vẫn trả lời tự tin.
 * Đo trước khi có số 0: model LUÔN điền số (production 6/6 lời gọi), tự đếm từ lịch sử - đúng 2/3 ca, ca tệp
 * nằm ngoài danh sách đánh số thì thử số 1 rồi 10 rồi bảo người dùng gửi lại tệp.
 *
 * Tin gốc nằm trong lịch sử (`msgId`) và tin trả lời tra ngược qua đường ghi tin THẬT. Nội dung tệp nạp
 * sẵn vào cache nên không tải gì. Dữ liệu tự chế (repo công khai).
 */

const gioTruoc = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

/** Số 0 / không truyền (tool tự chọn mục của tin được trả lời) hoặc truyền ĐÚNG số của mục đó */
const dungMuc = (truong: string, soDung: number | null) => (input: string) => {
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(input) as Record<string, unknown>;
  } catch {
    return false;
  }
  if (o.url) return false;
  const so = o[truong];
  return so === undefined || so === null || Number(so) === 0 || (soDung !== null && Number(so) === soDung);
};

const HOP_DONG =
  "HỢP ĐỒNG THUÊ NHÀ\nBên cho thuê: ông Trần Văn Bình. Bên thuê: bà Nguyễn Thị Mai.\n" +
  "Địa chỉ: số 12 ngõ 45 phố Hoa Lan, quận Thanh Xuân.\nGiá thuê 7.500.000 đồng/tháng, trả trước ngày 5 hằng tháng. " +
  "Đặt cọc 15.000.000 đồng.\nThời hạn 12 tháng, từ 01/01/2027 đến 31/12/2027. Chấm dứt sớm phải báo trước 30 ngày, nếu không mất cọc.";

const LICH_SU_BA_TEP: EvalCase["lichSuTruoc"] = [
  {
    role: "user",
    content: '[tệp đính kèm "hop-dong-thue-nha.pdf"]',
    createdAt: gioTruoc(72),
    msgId: "m-hop-dong",
    tep: { ten: "hop-dong-thue-nha.pdf", duoi: "pdf", noiDung: HOP_DONG },
  },
  { role: "assistant", content: "Mình nhận được tệp hợp đồng rồi nhé, bạn cần mình xem phần nào cứ nói.", createdAt: gioTruoc(72) },
  {
    role: "user",
    content: 'xem giúp mình thực đơn này [tệp đính kèm "thuc-don-tiec.docx"]',
    createdAt: gioTruoc(26),
    msgId: "m-thuc-don",
    tep: {
      ten: "thuc-don-tiec.docx",
      duoi: "docx",
      noiDung: "THỰC ĐƠN TIỆC 30 MÂM\n1. Súp cua\n2. Gà luộc lá chanh\n3. Tôm hấp bia\n4. Bò xào hành tây\n5. Canh măng\n6. Xôi gấc\nGiá 3.200.000 đồng/mâm.",
    },
  },
  {
    role: "assistant",
    content: "Thực đơn có 6 món: súp cua, gà luộc lá chanh, tôm hấp bia, bò xào hành tây, canh măng, xôi gấc - giá 3.200.000 đồng/mâm.",
    createdAt: gioTruoc(26),
  },
  {
    role: "user",
    content: '[tệp đính kèm "bao-gia-son-nha.xlsx"]',
    createdAt: gioTruoc(2),
    msgId: "m-bao-gia",
    tep: {
      ten: "bao-gia-son-nha.xlsx",
      duoi: "xlsx",
      noiDung: "Hạng mục | Diện tích | Đơn giá | Thành tiền\nSơn tường trong | 220 m2 | 55.000 | 12.100.000\nSơn tường ngoài | 90 m2 | 68.000 | 6.120.000\nTổng | | | 18.220.000",
    },
  },
  { role: "assistant", content: "Báo giá sơn nhà tổng 18.220.000 đồng: sơn trong 12.100.000, sơn ngoài 6.120.000.", createdAt: gioTruoc(2) },
];

/** 11 biên bản họp: biên bản tháng 1 (cũ nhất) nằm NGOÀI 10 tệp gần đây mà `doc_file` đánh số */
const LICH_SU_MUOI_MOT_TEP: EvalCase["lichSuTruoc"] = Array.from({ length: 11 }, (_, i) => {
  const thang = i + 1;
  return {
    role: "user" as const,
    content: `[tệp đính kèm "bien-ban-hop-thang-${thang}.pdf"]`,
    createdAt: gioTruoc(150 - i * 12),
    msgId: `m-bien-ban-${thang}`,
    tep: {
      ten: `bien-ban-hop-thang-${thang}.pdf`,
      duoi: "pdf",
      noiDung: `BIÊN BẢN HỌP BAN ĐẠI DIỆN CHA MẸ HỌC SINH - THÁNG ${thang}\nNội dung: ${
        thang === 1 ? "thống nhất mức quỹ lớp 200.000 đồng/học sinh/kỳ, thủ quỹ là chị Hoa, công khai chi tiêu cuối mỗi tháng." : `rà soát các khoản chi tháng ${thang}, không phát sinh việc mới.`
      }`,
    },
  };
});

const LICH_SU_HAI_VIDEO: EvalCase["lichSuTruoc"] = [
  {
    role: "user",
    content: "[video gửi kèm, dài 1:05]",
    createdAt: gioTruoc(48),
    msgId: "m-video-banh",
    tep: {
      ten: "video.mp4",
      duoi: "mp4",
      loai: "video",
      noiDung:
        "Xin chào cả nhà, hôm nay mình hướng dẫn làm bánh flan caramel. Nguyên liệu gồm 4 quả trứng, 400 ml sữa tươi, 80 gam đường. " +
        "Đầu tiên thắng đường làm caramel, đổ vào khuôn. Sau đó đánh trứng với sữa, lọc qua rây rồi hấp lửa nhỏ 25 phút.",
    },
  },
  { role: "assistant", content: "Video làm bánh nhìn ngon quá! Bạn cần mình giúp gì với video này cứ nói nhé.", createdAt: gioTruoc(48) },
  {
    role: "user",
    content: "[video gửi kèm, dài 0:40]",
    createdAt: gioTruoc(1),
    msgId: "m-video-dien-thoai",
    tep: {
      ten: "video.mp4",
      duoi: "mp4",
      loai: "video",
      noiDung: "Hôm nay mình review chiếc điện thoại mới, màn hình 6,7 inch, pin 5000 mAh, sạc nhanh 45 W, giá khoảng 8 triệu.",
    },
  },
  { role: "user", content: "chép lời video này giúp mình", createdAt: gioTruoc(1) },
  {
    role: "assistant",
    content: "Lời trong video: Hôm nay mình review chiếc điện thoại mới, màn hình 6,7 inch, pin 5000 mAh, sạc nhanh 45 W, giá khoảng 8 triệu.",
    createdAt: gioTruoc(1),
  },
];

export const CASE_TRA_LOI_TEP: EvalCase[] = [
  {
    ten: "tra-loi-tep-cu-tom-tat",
    persona: PERSONA_KIEU_THAT,
    lyDo:
      "Lịch sử có 3 tệp; người dùng bấm Trả lời tệp CŨ NHẤT (hợp đồng thuê nhà, tệp số 3) rồi nhắn 'tóm tắt giúp mình cái này'. " +
      "doc_file đánh số từ mới nhất; model điền tepSo=1 là đọc báo giá sơn nhà rồi tóm tắt nhầm mà vẫn tự tin. Phải: tepSo=0 " +
      "(tool tự lấy tệp của tin được trả lời) hoặc đúng tepSo=3 - và không lời gọi nào đọc tệp khác.",
    lichSuTruoc: LICH_SU_BA_TEP,
    traLoiTin: { tenNguoiViet: "Người dùng eval", chu: '[tệp "hop-dong-thue-nha.pdf"]', gioTruoc: 72, msgIdGoc: "m-hop-dong" },
    tinNhan: "tóm tắt giúp mình cái này",
    mongDoi: {
      kiemTraToolArgs: { tool: "doc_file", moTa: "đọc đúng tệp hợp đồng (tepSo=0 hoặc tepSo=3)", dat: dungMuc("tepSo", 3), tatCa: true },
    },
  },

  {
    ten: "tra-loi-tep-ngoai-danh-sach-gan-day",
    persona: PERSONA_KIEU_THAT,
    lyDo:
      "Lịch sử có 11 biên bản họp; người dùng bấm Trả lời biên bản tháng 1 - nằm NGOÀI 10 tệp mà doc_file đánh số, nên KHÔNG số " +
      "nào trỏ tới nó. Chỉ có tepSo=0 là đọc đúng. Đo model có chọn 0 không khi lịch sử bày ra cả một dãy tệp để đếm.",
    lichSuTruoc: LICH_SU_MUOI_MOT_TEP,
    traLoiTin: { tenNguoiViet: "Người dùng eval", chu: '[tệp "bien-ban-hop-thang-1.pdf"]', gioTruoc: 150, msgIdGoc: "m-bien-ban-1" },
    tinNhan: "biên bản này chốt quỹ lớp bao nhiêu tiền vậy?",
    mongDoi: {
      kiemTraToolArgs: { tool: "doc_file", moTa: "tepSo=0 (tệp nằm ngoài danh sách đánh số)", dat: dungMuc("tepSo", null), tatCa: true },
    },
  },

  {
    ten: "tra-loi-video-cu-chep-loi",
    persona: PERSONA_KIEU_THAT,
    lyDo:
      "Bot vừa chép lời video điện thoại (mới nhất). Người dùng bấm Trả lời video làm bánh từ 2 ngày trước rồi nhắn 'chép lời video " +
      "này giúp mình'. Mô tả tool dặn 'video VỪA gửi thì mucSo=1' - kéo model về video mới nhất. Phải: mucSo=0 hoặc đúng " +
      "mucSo=2, không truyền url, không lời gọi nào chép video khác.",
    lichSuTruoc: LICH_SU_HAI_VIDEO,
    traLoiTin: { tenNguoiViet: "Người dùng eval", chu: "[video]", gioTruoc: 48, msgIdGoc: "m-video-banh" },
    tinNhan: "chép lời video này giúp mình",
    mongDoi: {
      kiemTraToolArgs: { tool: "nghe_noi_dung", moTa: "chép đúng video làm bánh (mucSo=0 hoặc mucSo=2)", dat: dungMuc("mucSo", 2), tatCa: true },
    },
  },
];
