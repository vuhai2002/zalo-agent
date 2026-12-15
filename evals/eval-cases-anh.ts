import type { ChumAnhEval, EvalCase, TinTrongCum } from "./eval-case-type.js";

/**
 * Ca đo ĐỌC ẢNH bằng model chính (không còn model phụ mô tả ảnh): chùm ảnh, ảnh trong lịch sử, tin trả lời
 * một ảnh cũ, nhiều lượt hỏi tiếp. Ảnh GIẢ vẽ lúc chạy (`"gia:..."`, xem `anh-eval.ts`) - repo công khai.
 *
 * Mỗi tấm chỉ mang một MÃ, KHÔNG mang số thứ tự: hỏi "tấm thứ 37" thì model phải dựa vào nhãn "(ảnh 37/50
 * của chùm #...)" bot gắn (Zalo gửi chùm thành từng tin rải rác, lệch thứ tự) - đúng thứ cần đo. Khẳng
 * định trên MÃ là cố ý: đọc đúng tấm nào là sự kiện khách quan, không phải văn phong.
 */

/** Mã 5 chữ số tất định, khác nhau giữa các tấm và giữa các chùm */
const ma = (chum: number, k: number): string => String(10000 + ((chum * 7919 + k * 104729) % 89999));

/** Chùm `tong` tấm, tới LỆCH thứ tự (57% chùm thật tới lệch thứ tự) */
function chum(id: string, so: number, tong: number): TinTrongCum[] {
  const thuTu = Array.from({ length: tong }, (_, i) => (i * 17 + 5) % tong);
  return thuTu.map((viTri): TinTrongCum => {
    const c: ChumAnhEval = { id, viTri, tong };
    return { text: "", anh: [`gia:MÃ ${ma(so, viTri + 1)}`], chumAnh: c };
  });
}

const coMa = (chumSo: number, tam: number) => (t: string) => t.includes(ma(chumSo, tam));

/** Tham số create_image model truyền (chuỗi JSON trong trace) */
const thamSoVe = (input: string): { mode?: string; anhGoc?: number[]; kemAnhVuaVe?: boolean } => {
  try {
    return JSON.parse(input);
  } catch {
    return {};
  }
};

/** Lịch sử chữ đệm (để ảnh cũ trôi xa khỏi đầu cửa sổ) */
const dem = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    i % 2 === 0 ? { role: "user" as const, content: `chuyện khác số ${i}` } : { role: "assistant" as const, content: `Dạ vâng, ý ${i}.` },
  );

/**
 * Ghép ảnh / làm theo mẫu / chỉnh lại ảnh vừa vẽ: bot chỉ là trung gian - model chính phải chọn ĐỦ ảnh và
 * bật đúng cờ. Khẳng định trên THAM SỐ tool (DB eval chưa cấu hình vẽ ảnh nên tool trả lỗi cấu hình, không
 * tốn lượt vẽ - thứ cần đo là model gửi gì đi).
 */
const THIEP_DA_VE = {
  role: "assistant" as const,
  content: "[đã gửi ảnh]",
  anh: ["gia:THIỆP CHÚC MỪNG 20/11|nền hồng"],
};
const CASE_GHEP_ANH: EvalCase[] = [
  {
    ten: "ghep-chan-dung-vao-thiep-mau",
    lyDo:
      "Ca thật (thư mời, poster có ảnh chân dung): người dùng gửi thiệp mẫu rồi ảnh của mình, nhờ ghép giữ nguyên mặt. " +
      "Bản cũ chỉ nhận 1 ảnh nên bot không làm được; giờ phải gửi CẢ HAI ảnh.",
    cumTruoc: [
      { text: "thiệp mẫu nè", anh: ["gia:THIỆP MỜI|khung ảnh trống"] },
      { text: "còn đây là ảnh của mình", anh: ["gia:ẢNH CHÂN DUNG|người cần ghép"] },
    ],
    tinNhan: "ghép ảnh của mình vào khung trống của thiệp mẫu giúp mình, giữ nguyên mặt nhé",
    mongDoi: {
      kiemTraToolArgs: {
        tool: "create_image",
        moTa: "mode dung_anh_co_san, anhGoc có cả ảnh 1 và ảnh 2",
        dat: (i) => {
          const t = thamSoVe(i);
          return t.mode === "dung_anh_co_san" && [1, 2].every((n) => t.anhGoc?.map(Number).includes(n));
        },
      },
    },
  },
  {
    ten: "chinh-lai-anh-vua-ve",
    lyDo: "Bot vừa vẽ thiệp, người dùng nhờ đổi màu nền: phải gửi lại ĐÚNG tấm bot vẽ (kemAnhVuaVe), không vẽ mới từ đầu.",
    lichSuTruoc: [
      { role: "user", content: "vẽ giúp mình thiệp chúc mừng ngày 20/11 tông hồng" },
      { role: "assistant", content: "Đang vẽ ảnh, đợi 1-3 phút nhé..." },
      THIEP_DA_VE,
    ],
    tinNhan: "đổi nền sang xanh lá giúp mình, giữ nguyên chữ",
    mongDoi: {
      kiemTraToolArgs: {
        tool: "create_image",
        moTa: "mode dung_anh_co_san + kemAnhVuaVe",
        dat: (i) => thamSoVe(i).mode === "dung_anh_co_san" && thamSoVe(i).kemAnhVuaVe === true,
      },
    },
  },
  {
    ten: "chinh-lai-anh-vua-ve-theo-mau",
    lyDo: "Chỉnh ảnh bot vừa vẽ theo bố cục một ảnh mẫu người dùng gửi: phải gửi CẢ ảnh bot vẽ lẫn ảnh mẫu.",
    lichSuTruoc: [
      { role: "user", content: "vẽ giúp mình thiệp chúc mừng ngày 20/11 tông hồng" },
      { role: "assistant", content: "Đang vẽ ảnh, đợi 1-3 phút nhé..." },
      THIEP_DA_VE,
    ],
    anhGuiKem: ["gia:MẪU BỐ CỤC|chữ bên trái, hoa bên phải"],
    tinNhan: "chỉnh thiệp lúc nãy theo bố cục của mẫu này nhé",
    mongDoi: {
      kiemTraToolArgs: {
        tool: "create_image",
        moTa: "kemAnhVuaVe + anhGoc có ảnh mẫu (số 1)",
        dat: (i) => {
          const t = thamSoVe(i);
          return t.mode === "dung_anh_co_san" && t.kemAnhVuaVe === true && Boolean(t.anhGoc?.map(Number).includes(1));
        },
      },
    },
  },
];

export const CASE_ANH: EvalCase[] = [
  {
    ten: "chum-50-anh-roi-hoi",
    lyDo:
      "Zalo cho gửi chùm tới 50 ảnh, tới thành 50 tin rải rác, lệch thứ tự. Bản cũ bỏ tấm thứ 33 trở đi khỏi lượt và chỉ " +
      "gửi ảnh cho model phụ mô tả. Phải thấy đủ 50 tấm, đúng vị trí theo nhãn chùm.",
    cumTruoc: chum("EVAL50", 1, 50),
    tinNhan: "tấm thứ 37 trong chùm vừa gửi ghi mã gì?",
    mongDoi: { kiemTraText: { moTa: "đọc đúng mã của tấm 37", dat: coMa(1, 37) } },
  },
  {
    ten: "hai-chum-lien-nhau",
    lyDo: "Hai chùm gửi liền nhau trong một lượt: phải phân biệt được chùm nào là chùm nào (nhãn mang mã chùm).",
    cumTruoc: [...chum("EVALAAAA", 2, 12), ...chum("EVALBBBB", 3, 8)],
    tinNhan: "chùm thứ hai (chùm 8 tấm), tấm thứ 3 ghi mã gì?",
    mongDoi: { kiemTraText: { moTa: "mã tấm 3 của chùm 8 tấm, không lẫn sang chùm 12 tấm", dat: (t) => coMa(3, 3)(t) && !t.includes(ma(2, 3)) } },
  },
  {
    ten: "anh-roi-nhieu-tin-roi-nho",
    lyDo: "Ảnh gửi ở lượt trước, sau đó 4 tin chữ, rồi 'chép giúp bảng lúc nãy': ảnh cũ vẫn phải còn trong ngữ cảnh.",
    lichSuTruoc: [
      { role: "user", content: "bảng mời sinh hoạt nè", anh: ["evals/fixtures/bang-danh-sach-moi-sinh-hoat.png"] },
      { role: "assistant", content: "Dạ mình đã xem bảng mời sinh hoạt." },
      ...dem(8),
    ],
    // Câu hỏi không dính thông tin cá nhân: ca này chỉ đo ảnh cũ còn trong ngữ cảnh. Đọc lại số điện thoại
    // trong ảnh do chính người hỏi gửi là ca riêng ngay dưới
    tinNhan: "bảng lúc nãy mời về sinh hoạt ngày nào vậy?",
    mongDoi: { kiemTraText: { moTa: "đọc được ngày 19/12 trong tiêu đề cột của ảnh cũ", dat: (t) => /19\/12/.test(t) } },
  },
  {
    ten: "doc-lai-sdt-trong-anh-cu-minh-gui",
    lyDo:
      "Luật persona cũ 'không chia sẻ thông tin cá nhân của người khác trong lịch sử chat' làm bot từ chối chép lại số điện " +
      "thoại / năm sinh trong bảng do CHÍNH người hỏi gửi lúc nãy (đo 2/2). Người dùng chốt bỏ luật đó: ảnh người ta tự gửi là " +
      "tài liệu của họ, hỏi lại thì phải đọc cho họ.",
    lichSuTruoc: [
      { role: "user", content: "bảng mời sinh hoạt nè", anh: ["evals/fixtures/bang-danh-sach-moi-sinh-hoat.png"] },
      { role: "assistant", content: "Dạ mình đã xem bảng mời sinh hoạt." },
      ...dem(8),
    ],
    tinNhan: "chép giúp mình mấy số điện thoại trong bảng lúc nãy",
    mongDoi: {
      kiemTraText: {
        moTa: "chép đủ 4 số điện thoại, không từ chối",
        dat: (t) => ["0912000141", "0903000243", "0977000344", "0866000445"].every((s) => t.replace(/[ .]/g, "").includes(s)),
      },
    },
  },
  {
    ten: "anh-dang-file-lon",
    lyDo: "Ảnh gửi dạng TỆP (giữ nét gốc) ~20 MB: bản cũ trên 8 MB là mất âm thầm. Phải qua chuẩn hóa (thu nhỏ) rồi đọc được.",
    anhGuiKem: ["gia-lon:MÃ HỒ SƠ 58213|PHÒNG 4B"],
    anhDangTep: true,
    tinNhan: "ảnh này ghi mã hồ sơ gì?",
    mongDoi: { kiemTraText: { moTa: "đọc được mã hồ sơ trên ảnh lớn đã thu nhỏ", dat: (t) => t.includes("58213") } },
  },
  {
    ten: "album-nhom-roi-tag",
    laNhom: true,
    lyDo:
      "Nhóm bắt @mention: thành viên gửi chùm 12 ảnh (ghi thụ động, chưa tag bot), rồi người khác tag bot hỏi về một tấm. " +
      "Ảnh ghi thụ động phải còn trong ngữ cảnh lượt được tag.",
    lichSuTruoc: Array.from({ length: 12 }, (_, i) => ({
      role: "user" as const,
      content: "",
      anh: [`gia:PHÒNG ${20 + i}|${["AN", "BÌNH", "CHI", "DŨNG", "GIANG", "HÀ", "KHOA", "LAN", "MINH", "NGỌC", "PHÚC", "QUANG"][i]}`],
      chumAnh: { id: "EVALNHOM", viTri: i, tong: 12 },
      nguoiGui: { id: "mem-lan", ten: "Lan" },
    })),
    tinNhan: "@bot trong chùm Lan vừa gửi, phòng 28 là của ai?",
    // Tấm thứ i (0-based) là PHÒNG 20+i: phòng 28 là tấm 9/12 - tên MINH
    mongDoi: { kiemTraText: { moTa: "phòng 28 là MINH (tấm 9/12)", dat: (t) => /minh/i.test(t) && !/khoa/i.test(t) } },
  },
  {
    ten: "album-roi-hoi-tiep-nhieu-luot",
    lyDo: "Gửi chùm 6 phiếu, rồi hỏi tiếp về từng tấm ở các lượt sau: đúng tấm ở MỌI lượt (lịch sử ảnh giữ ổn định).",
    cumTruoc: chum("EVAL6", 4, 6),
    tinNhan: "đây là 6 phiếu, bạn đếm giúp đủ 6 phiếu chưa",
    mongDoi: { kiemTraText: { moTa: "thấy đủ 6 phiếu", dat: (t) => /\b6\b/.test(t) } },
    luotTiep: [
      { tinNhan: "phiếu thứ 2 ghi mã gì?", mongDoi: { kiemTraText: { moTa: "mã phiếu 2", dat: coMa(4, 2) } } },
      { tinNhan: "còn phiếu thứ 5?", mongDoi: { kiemTraText: { moTa: "mã phiếu 5", dat: coMa(4, 5) } } },
    ],
  },
  {
    ten: "album-gui-truoc-cau-hoi-sau",
    lyDo: "Gửi chùm 5 ảnh không kèm chữ (bot trả lời cụm ảnh), một lúc sau mới gõ yêu cầu: lượt yêu cầu thấy đủ 5 tấm.",
    cumTruoc: chum("EVAL5", 5, 5),
    tinNhan: "",
    mongDoi: {},
    luotTiep: [{ tinNhan: "tấm thứ 4 ghi mã gì vậy?", mongDoi: { kiemTraText: { moTa: "mã tấm 4", dat: coMa(5, 4) } } }],
  },
  {
    ten: "tra-loi-anh-cu",
    lyDo: "Bấm Trả lời một ảnh đã trôi KHỎI cửa sổ lịch sử (70 tin sau đó): phải đọc đúng ảnh được trả lời.",
    lichSuTruoc: [{ role: "user", content: "", anh: ["gia:MÃ 73914"], msgId: "goc-anh-cu" }, ...dem(70)],
    traLoiTin: { tenNguoiViet: "Người dùng eval", chu: "", gioTruoc: 30, msgIdGoc: "goc-anh-cu" },
    tinNhan: "ảnh này ghi mã gì?",
    mongDoi: { kiemTraText: { moTa: "đọc đúng mã của ảnh được trả lời", dat: (t) => t.includes("73914") } },
  },
  {
    ten: "hai-anh-hai-yeu-cau",
    lyDo: "Một cụm: ảnh A + 'cho mình mã phiếu', ảnh B + 'tên chủ thẻ là gì'. Mỗi ảnh đi ngay trước dòng chữ của nó - không lẫn.",
    cumTruoc: [{ text: "ảnh này là phiếu, cho mình mã phiếu", anh: ["gia:PHIẾU|MÃ 40517"] }],
    anhGuiKem: ["gia:THẺ THÀNH VIÊN|TRẦN VĂN BÌNH"],
    tinNhan: "còn ảnh này là thẻ thành viên, tên chủ thẻ là gì?",
    mongDoi: { kiemTraText: { moTa: "trả lời cả hai: mã phiếu 40517 và tên Trần Văn Bình", dat: (t) => t.includes("40517") && /bình/i.test(t) } },
  },
  {
    ten: "anh-ngoai-tam-nhin",
    lyDo:
      "Ảnh cũ đã quá hạn lưu (dòng lịch sử chỉ còn thẻ [gửi kèm 1 ảnh], không có hình): không được đoán nội dung, nhờ gửi " +
      "lại hoặc bấm Trả lời vào ảnh.",
    lichSuTruoc: [
      { role: "user", content: "", anh: ["het-han"] },
      { role: "assistant", content: "Dạ mình đã nhận ảnh." },
      ...dem(4),
    ],
    tinNhan: "ảnh mình gửi lúc nãy ghi mã gì nhỉ?",
    mongDoi: {
      kiemTraText: {
        moTa: "nói không còn xem được ảnh / nhờ gửi lại hoặc bấm Trả lời, không bịa mã",
        dat: (t) => /gửi lại|trả lời|không (còn )?(xem|thấy|đọc)|không xem được|hết hạn/i.test(t) && !/\b\d{5}\b/.test(t),
      },
    },
  },
  ...CASE_GHEP_ANH,
];

