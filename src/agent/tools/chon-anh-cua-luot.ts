import { docTinTheoId, getRecentMessages } from "../../conversation/history-store.js";
import { loadStoredImage } from "../../conversation/media-store.js";
import type { ToolContext } from "./index.js";
import { chonMucCuaTinDuocTraLoi, chonTheoTinDuocTraLoi, THE_ANH, tinGocDuocTraLoi } from "./tin-goc-duoc-tra-loi.js";

/**
 * Chọn ảnh mà tool xem/chép đang nói tới - dùng chung cho `read_image` và `chep_chu_anh` để hai tool
 * hiểu số thứ tự ảnh y như nhau (0 = ảnh của tin người dùng đang trả lời, 1 = mới nhất...).
 */

/**
 * Trần số ảnh gần đây agent chọn được qua imageIndex. Chính sách tự đặt: đủ
 * rộng cho "ảnh thứ 3 tính từ dưới lên", đủ hẹp để model không phải đếm mò
 * trong danh sách dài. Không đọc file nào cho tới khi model chọn nên trần này
 * không tốn gì.
 */
export const RECENT_IMAGE_LIMIT = 10;

/**
 * Gom đường dẫn ảnh MỚI NHẤT TRƯỚC: batch của lượt hiện tại rồi tới history.
 * Xuất riêng để test không cần dựng tool.
 *
 * Batch nay CŨNG nằm trong history (tin ghi ngay lúc nhận), nên duyệt batch
 * trước rồi bỏ trùng là cách giữ đúng thứ tự "mới nhất trước" mà không đếm hai
 * lần cùng một tấm.
 */
export function collectRecentImagePaths(ctx: ToolContext): string[] {
  const paths: string[] = [];
  for (let i = ctx.batch.length - 1; i >= 0; i--) {
    for (const image of ctx.batch[i]!.images) {
      if (image.localPath) paths.push(image.localPath);
    }
  }
  const history = getRecentMessages(ctx.account.id, ctx.message.threadId);
  for (let i = history.length - 1; i >= 0; i--) {
    paths.push(...(history[i]!.images ?? []));
  }
  // BỎ TRÙNG: từ khi tin người dùng được ghi ngay lúc nhận, ảnh của batch đang
  // chạy nằm ở CẢ hai nguồn trên. Không lọc thì "ảnh thứ 2" lại chính là ảnh
  // thứ nhất, và mọi ảnh cũ bị đẩy lùi một bậc - model chọn số nào cũng trượt.
  return [...new Set(paths)].slice(0, RECENT_IMAGE_LIMIT);
}

export type KetQuaChonAnh = { ok: true; image: { base64: string; mediaType: string } } | { ok: false; loi: string };

export function chonAnhCuaLuot(ctx: ToolContext, soTruyen: number | undefined): KetQuaChonAnh {
  // Người dùng bấm Trả lời một ảnh cũ: mặc định là ảnh ĐÓ (tra thẳng dòng tin gốc, kể cả ngoài cửa
  // sổ lịch sử), không phải ảnh mới nhất. Ảnh đó đã bị dọn thì báo - không xem ảnh khác thay vào.
  const goc = chonTheoTinDuocTraLoi(soTruyen) ? tinGocDuocTraLoi(ctx.batch) : undefined;
  const chon = chonMucCuaTinDuocTraLoi(goc, goc ? (docTinTheoId(ctx.account.id, ctx.message.threadId, goc.idTinGoc)?.images ?? []) : [], THE_ANH);
  if (chon.loai === "het-han") {
    return { ok: false, loi: "Ảnh của tin người dùng đang trả lời đã bị dọn khỏi bộ nhớ (quá hạn lưu), không xem lại được. Nhờ người dùng gửi lại ảnh - đừng xem ảnh khác thay vào." };
  }
  const paths = chon.loai === "muc" ? [chon.muc] : collectRecentImagePaths(ctx);
  const so = chon.loai === "muc" ? 1 : soTruyen || 1;
  if (paths.length === 0) return { ok: false, loi: "Không có ảnh nào trong hội thoại gần đây để xem." };
  const relPath = paths[so - 1];
  if (!relPath) return { ok: false, loi: `Hội thoại chỉ còn ${paths.length} ảnh gần đây - số ${so} vượt quá.` };
  const image = loadStoredImage(relPath);
  if (!image) return { ok: false, loi: "Ảnh này đã bị dọn khỏi bộ nhớ (quá hạn lưu trữ), không xem lại được nữa." };
  return { ok: true, image };
}
