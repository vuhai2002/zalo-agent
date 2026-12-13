import { docTinTheoId } from "../../conversation/history-store.js";
import { chuCoDinhDang } from "../../zalo/dinh-dang-sang-cu-phap-bot.js";
import { tachTheDinhKemCuoiTin } from "../../zalo/tach-the-dinh-kem-cuoi-tin.js";
import type { ToolContext } from "./index.js";
import type { KetQuaKhopNguyenVan } from "./khop-nguyen-van.js";
import { tinGocDuocTraLoi, trichDanMoiNhat } from "./tin-goc-duoc-tra-loi.js";

/**
 * Nguyên văn TIN NGƯỜI DÙNG ĐANG BẤM TRẢ LỜI, cho `verbatim_note` với `tin_duoc_tra_loi`. Model chỉ thấy
 * đoạn trích trong thẻ (cắt 300 ký tự, đổi ngoặc) nên không chép đúng được - máy chủ lấy thẳng.
 *
 * - Tin gốc có trong lịch sử: lấy dòng đó (kèm thẻ màu nếu có - cùng dạng nguồn có định dạng của bộ
 *   khớp), BÓC thẻ đính kèm bot nối ở cuối ("[gửi kèm 1 ảnh]", "[tệp đính kèm ...]"); tin thoại lưu lời
 *   đã chép. Không còn chữ nào (tin chỉ có ảnh/tệp) thì từ chối - lưu thẻ của bot rồi báo "đã lưu" là
 *   lưu rác.
 * - Tin gốc là tin của BOT: dòng bot không lưu mã tin Zalo nên không tra được theo mã. Đối chiếu chữ
 *   trích (lời client khai) với lịch sử qua đúng bộ khớp nguyên văn; khớp thì lưu ĐOẠN GỐC lấy từ lịch
 *   sử, không phải chữ khai.
 */
export type KetQuaTinDuocTraLoi = { ok: true; chu: string } | { ok: false; loi: string };

const KHONG_TRA_LOI =
  "Tin hiện tại không trả lời tin nào còn trong lịch sử. Chép noi_dung nguyên văn từ tin gần đây, hoặc nhờ người dùng gửi lại.";

export function layNguyenVanTinDuocTraLoi(ctx: ToolContext, khop: (noiDung: string) => KetQuaKhopNguyenVan): KetQuaTinDuocTraLoi {
  const goc = tinGocDuocTraLoi(ctx.batch);
  if (goc) {
    const tin = docTinTheoId(ctx.account.id, ctx.message.threadId, goc.idTinGoc);
    if (!tin?.content.trim()) return { ok: false, loi: KHONG_TRA_LOI };
    const coDinhDang = tin.dinhDang ? chuCoDinhDang(tin.content, tin.dinhDang) : tin.content;
    const t = tachTheDinhKemCuoiTin(coDinhDang, { anh: true, soTep: 20, video: true, thoai: true });
    const chu = (t.chu || t.loiChepThoai || "").trim();
    return chu
      ? { ok: true, chu }
      : { ok: false, loi: "Tin người dùng đang trả lời chỉ có ảnh / tệp / tin thoại chưa nghe được, không có chữ nào để lưu nguyên văn. Nói rõ với người dùng." };
  }
  const t = trichDanMoiNhat(ctx.batch);
  if (t?.laBot && t.chu.trim()) {
    const kq = khop(t.chu);
    if (kq.ok) return { ok: true, chu: kq.doanGoc };
  }
  return { ok: false, loi: KHONG_TRA_LOI };
}
