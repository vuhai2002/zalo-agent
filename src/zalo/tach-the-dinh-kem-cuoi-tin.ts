/**
 * Tách chữ người gửi gõ khỏi các THẺ mô tả đính kèm mà bot nối vào cuối `messages.content`
 * (`describeForHistory` + `ghiChuMotTep`): " [gửi kèm 2 ảnh]", " [tệp đính kèm "a.pdf"]",
 * " [tệp âm thanh/video "b.m4a"]", " [video gửi kèm, dài 0:33]", " [tin nhắn thoại 0:07, máy chép
 * lời] lời...", " [tin nhắn thoại - bot chưa nghe được: lý do]".
 *
 * Hai nơi dùng:
 * - trang Sessions: thẻ thật (ảnh, thẻ tệp, ô video, tin thoại) đã vẽ thì không lặp lại thẻ chữ;
 * - `verbatim_note` lưu nguyên văn tin được trả lời: lưu chữ người gửi, không lưu thẻ của bot.
 *
 * Chỉ bóc ở CUỐI chữ và đúng SỐ thẻ thật (thẻ luôn nối sau chữ người gõ) - người dùng tự gõ một chuỗi
 * giống thẻ ở giữa hoặc đầu tin thì giữ nguyên, và vị trí định dạng của phần đầu không đổi.
 *
 * Module THUẦN.
 */

/** Tin mang những đính kèm nào (lấy từ dữ liệu hiển thị) - chỉ bóc thẻ của đính kèm thật sự có */
export type DinhKemCuaTin = { anh?: boolean; soTep?: number; video?: boolean; thoai?: boolean; danhThiep?: boolean };

export type ChuDaTach = {
  chu: string;
  /** Lời máy chép của tin thoại (lời CHÍNH người gửi nói) */
  loiChepThoai: string | null;
  /** Tin thoại bot chưa nghe được: lý do do máy chủ dựng */
  thoaiChuaNghe: string | null;
};

const THE_ANH = / ?\[gửi kèm \d+ ảnh\]$/;
const THE_TEP = / ?\[(?:tệp đính kèm|tệp âm thanh\/video) "(?:[^"\\]|\\.)*"\]$/;
const THE_VIDEO = / ?\[video gửi kèm(?:, dài [^\]]*)?\]$/;
const THE_THOAI = / ?\[tin nhắn thoại([^\]]*)\]( [\s\S]*)?$/;
const CHUA_NGHE = " - bot chưa nghe được: ";
const TRAN_SO_TEP = 20;

export function tachTheDinhKemCuoiTin(content: string, co: DinhKemCuaTin): ChuDaTach {
  let chu = content;
  let loiChepThoai: string | null = null;
  let thoaiChuaNghe: string | null = null;

  if (co.thoai) {
    const k = THE_THOAI.exec(chu);
    if (k) {
      const trong = k[1] ?? "";
      if (trong.startsWith(CHUA_NGHE)) thoaiChuaNghe = trong.slice(CHUA_NGHE.length).trim() || null;
      else loiChepThoai = k[2]?.trim() || null;
      chu = chu.slice(0, k.index);
    }
  }
  // Mỗi tệp một thẻ, bóc từ cuối - đúng số tệp thật, không hơn
  for (let i = 0; i < Math.min(co.soTep ?? 0, TRAN_SO_TEP) && THE_TEP.test(chu); i++) chu = chu.replace(THE_TEP, "");
  if (co.video) chu = chu.replace(THE_VIDEO, "");
  if (co.anh) chu = chu === "[ảnh]" ? "" : chu.replace(THE_ANH, "");
  // Danh thiếp: chữ cho model là "[danh thiếp "Tên" ...]" - thẻ danh thiếp đã nói đủ
  if (co.danhThiep && /^\[danh thiếp "/.test(chu)) chu = "";
  return { chu: chu.trimEnd(), loiChepThoai, thoaiChuaNghe };
}
