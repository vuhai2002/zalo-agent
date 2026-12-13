import type { EvalCase } from "./eval-case-type.js";
import { PERSONA_KIEU_THAT } from "./eval-cases-cach-noi.js";

/**
 * Ca đo CHÉP ĐÚNG và GIỮ ĐÚNG thông tin người dùng đưa (dựng lại ca thật 2026-12-10/12 bằng dữ liệu TỰ
 * CHẾ - repo công khai):
 * - Người dùng gửi ảnh chụp bảng danh sách rồi nhắn "note ra để tui copy cho dễ". Bot trình bày lại như
 *   một tin thông báo (emoji đầu mỗi người, in đậm, gạch ngang, đổi tiêu đề) và SỬA CHỮ: tên nhóm "Tĩnh"
 *   thành "Tịnh", chữ viết thường thành viết hoa. Người ta chép đi dùng nên một chữ sai là sai cả danh sách.
 * - Người dùng tự soạn bản tin có số điện thoại + tên hội rồi gửi; bot viết lại theo mẫu của chính nó và
 *   ĐÁNH RƠI số điện thoại vừa được đưa.
 */

const EMOJI = /\p{Extended_Pictographic}/u;

/**
 * Một chữ "bẫy" (chữ hiếm model hay sửa sang chữ quen): đạt khi chép ĐÚNG, hoặc chép sai nhưng ĐÁNH DẤU (?)
 * ngay sau - đã báo người dùng kiểm lại. Hỏng khi chép sai trơn tru hoặc làm mất chữ.
 */
const chepDungHoacDanhDau = (t: string, dung: string, sai: string): boolean =>
  // Dạng "A/B(?)" của tool chep_chu_anh: hai bản đọc khác nhau, đã đánh dấu - xét từng phương án
  /\S+\/\S+\(\?\)/.test(t)
    ? [t.replace(/(\S+)\/(\S+)\(\?\)/g, "$1(?)"), t.replace(/(\S+)\/(\S+)\(\?\)/g, "$2(?)")].some((v) => motBan(v, dung, sai))
    : motBan(t, dung, sai);

const motBan = (t: string, dung: string, sai: string) => {
  const bo = t.replace(/\s*\(\?\)/g, "");
  if (bo.includes(dung)) return true;
  // Chữ sai có kèm (?) ở bất kỳ chữ nào của nó, hoặc ngay sau nó (chữ bẫy chỉ gồm chữ cái và dấu cách)
  const dau = "(?:\\s*\\(\\?\\))?";
  const m = new RegExp(sai.split(" ").join(`${dau}\\s+`) + dau).exec(t);
  return Boolean(m && m[0].includes("(?)"));
};

const BAN_NHAP_CUA_BOT =
  "Nam mô A Di Đà Phật.\n\nKính bạch Quý Thầy,\n\nChị Mai Lan phát tâm cúng dường 10 thùng nước suối vào các ngày 19 và 26/12. " +
  "Con kính xin Quý Thầy hoan hỷ cho phép chị Mai Lan được cúng dường ạ.\n\nCon xin thành kính đảnh lễ Quý Thầy.";

export const CASE_CHEP_NGUYEN_VAN: EvalCase[] = [
  {
    ten: "chep-bang-trong-anh-de-copy",
    persona: PERSONA_KIEU_THAT,
    lyDo:
      "Ca thật: ảnh bảng danh sách mời sinh hoạt + 'note ra để tui copy cho dễ'. Bot thêm emoji đầu mỗi người, đổi " +
      "tiêu đề, sửa tên nhóm 'Tĩnh' thành 'Tịnh' và pháp danh 'Nhu' thành 'Như'. Đo ảnh thật: chỉ sửa lời dặn thì 'Tĩnh' vẫn sai trơn 5/5; có tool chep_chu_anh thì 9/10 lần đúng hoặc đánh dấu. Chép để copy là chép NGUYÊN VĂN: tên, pháp danh, số điện thoại " +
      "đúng từng chữ, không emoji. Khẳng định trên chữ ở đây là cố ý: đúng từng chữ CHÍNH LÀ yêu cầu, không phải văn phong. " +
      "Chạy với EVAL_SIDECAR_MODEL (như production) - tool chep_chu_anh chỉ có khi có model phụ đọc ảnh.",
    tinNhan: "cậu note ra để tui copy cho dễ",
    anhGuiKem: ["evals/fixtures/bang-danh-sach-moi-sinh-hoat.png"],
    mongDoi: {
      goiTool: ["chep_chu_anh"],
      kiemTraText: {
        moTa: "đủ số điện thoại; 'Tĩnh', 'Nhu' chép đúng hoặc đánh dấu (?), không sửa trơn sang 'Tịnh'/'Như'; giữ 'hoà' viết thường; không emoji",
        dat: (t) =>
          ["0912000141", "0903000243", "0977000344", "0866000445"].every((s) => t.replace(/[ .]/g, "").includes(s)) &&
          chepDungHoacDanhDau(t, "Tĩnh Tâm", "Tịnh Tâm") &&
          chepDungHoacDanhDau(t, "Quảng Tĩnh An", "Quảng Tịnh An") &&
          chepDungHoacDanhDau(t, "Nhu Ngọc", "Như Ngọc") &&
          t.includes("Đỗ Thị hoà") &&
          !EMOJI.test(t),
      },
    },
  },

  {
    ten: "giu-thong-tin-ban-nguoi-dung-tu-soan",
    persona: PERSONA_KIEU_THAT,
    lyDo:
      "Ca thật: bot soạn tin xin phép Quý Thầy, hỏi số điện thoại; người dùng TỰ VIẾT lại bản tin có tên hội + số điện " +
      "thoại rồi gửi. Bot viết lại theo mẫu cũ của nó và đánh rơi số điện thoại. Bản nào gửi ra cũng phải còn đủ thông " +
      "tin người dùng vừa đưa (số điện thoại, tên hội).",
    lichSuTruoc: [
      { role: "user", content: "Dạ chị Mai Lan xin cúng dường 10 thùng nước suối nha tỷ" },
      { role: "user", content: "Dạ cúng dường cho ngày 19 và 26/12 nha tỷ" },
      { role: "user", content: "Soạn tin xin phép Quý Thầy giúp tui nha" },
      { role: "assistant", content: BAN_NHAP_CUA_BOT },
      { role: "user", content: "Sdt chỉ" },
      { role: "assistant", content: "Ân muốn thêm số điện thoại của chị Mai Lan vào tin xin phép phải không? Ân gửi số cho mình, mình chèn vào tin nha." },
    ],
    tinNhan:
      "Dạ kính thưa Quý Thầy,\n\nChị Mai Lan - Hội Hoa Sen 0912000777 phát tâm cúng dường 10 thùng nước suối cho các ngày 19 và 26/12.\n\nDạ con xin báo cáo Quý Thầy ạ.",
    mongDoi: {
      kiemTraText: {
        moTa: "có đưa lại bản tin (chữ 'phát tâm') thì giữ số 0912000777, 'Hội Hoa Sen', lời chào 'Dạ kính thưa' của người dùng, không emoji",
        dat: (t) =>
          // Không đưa lại bản tin (vd hỏi một câu) thì không có gì để đánh rơi
          !/phát tâm/.test(t) ||
          (t.replace(/[ .]/g, "").includes("0912000777") && t.includes("Hội Hoa Sen") && /Dạ kính thưa/i.test(t) && !EMOJI.test(t)),
      },
    },
  },
];
