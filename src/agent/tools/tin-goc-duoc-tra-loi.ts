import type { ParsedMessage } from "../../zalo/zalo-message-parser.js";

/**
 * Tool đọc tệp / nghe / xem ảnh chọn mục theo số thứ tự tính từ MỚI NHẤT (mặc định 1). Người dùng bấm
 * "Trả lời" một tệp cũ rồi nhắn "tóm tắt cái này" thì mục cần đọc là tệp của TIN ĐƯỢC TRẢ LỜI, không
 * phải tệp mới nhất - thẻ trích dẫn còn mang `[tệp đính kèm "..."]` của tin gốc nên model gọi tool ngay
 * mà không truyền số, và trước đây đọc nhầm tệp mới nhất.
 *
 * Module THUẦN.
 */

/** `messages.id` của tin gốc mà batch đang trả lời (tin trả lời mới nhất trong batch) */
export function idTinGocDuocTraLoi(batch: readonly Pick<ParsedMessage, "trichDan">[] | undefined): number | undefined {
  if (!batch) return undefined;
  for (let i = batch.length - 1; i >= 0; i--) {
    const id = batch[i]!.trichDan?.idTinGoc;
    if (id) return id;
  }
  return undefined;
}

/**
 * Số thứ tự (từ 1) mặc định khi model không truyền: mục đầu tiên thuộc tin được trả lời nếu nó nằm
 * trong danh sách gần đây, không thì 1 (mới nhất) như trước.
 */
export function soThuTuMacDinh<T>(ds: readonly T[], idTinGoc: number | undefined, idDongCua: (x: T) => number | null | undefined): number {
  if (!idTinGoc) return 1;
  const i = ds.findIndex((x) => idDongCua(x) === idTinGoc);
  return i >= 0 ? i + 1 : 1;
}
