import type { ParsedMessage } from "../../zalo/zalo-message-parser.js";
import type { TrichDan } from "../../zalo/zalo-reply-quote-in.js";

/**
 * Tool đọc tệp / nghe / xem ảnh chọn mục theo số thứ tự tính từ MỚI NHẤT (mặc định 1). Người dùng bấm
 * "Trả lời" một tệp cũ rồi nhắn "tóm tắt cái này" thì mục cần đọc là tệp của TIN ĐƯỢC TRẢ LỜI, không
 * phải tệp mới nhất - thẻ trích dẫn còn mang `[tệp đính kèm "..."]` của tin gốc nên model gọi tool ngay
 * mà không truyền số, và trước đây đọc nhầm tệp mới nhất.
 *
 * Model chọn mục đó bằng số 0 (bỏ trống cũng vậy). PHẢI có giá trị tường minh: đo trên production, model
 * điền ĐỦ mọi trường của tool ở 6/6 lời gọi (số thứ tự luôn là 1, `url` rỗng cũng điền) - bản đầu chỉ
 * có "bỏ trống = tin được trả lời" nên nhánh đó không bao giờ chạy ngoài đời, eval thì tự đếm từ lịch sử
 * (đúng khi may, sai hẳn khi tệp nằm ngoài danh sách đánh số).
 *
 * Tool tra THẲNG mục gắn với dòng tin gốc (không giới hạn trong danh sách gần đây). Tin gốc từng có mục
 * loại đó mà nay đã hết hạn lưu thì báo hết hạn - KHÔNG lặng lẽ lấy mục mới nhất rồi trả lời như thể
 * đó là tệp người dùng đang hỏi.
 *
 * Module THUẦN.
 */

/** Số thứ tự model truyền có nghĩa "mục của tin người dùng đang trả lời" không: 0 hoặc bỏ trống */
export const chonTheoTinDuocTraLoi = (so: number | undefined): boolean => so === undefined || so === 0;

/** Thẻ trong nội dung tin gốc (chữ lưu ở lịch sử) cho biết tin đó từng mang mục loại nào */
export const THE_TAI_LIEU = /\[tệp đính kèm "/;
export const THE_NGHE = /\[(?:tin nhắn thoại|video gửi kèm|tệp âm thanh\/video)/;
export const THE_ANH = /\[gửi kèm \d+ ảnh\]|^\[ảnh\]$/;

/** Tin được trả lời (đã tra thấy trong lịch sử lúc nhận) - tin trả lời mới nhất trong batch */
export function tinGocDuocTraLoi(
  batch: readonly Pick<ParsedMessage, "trichDan">[] | undefined,
): (TrichDan & { idTinGoc: number }) | undefined {
  if (!batch) return undefined;
  for (let i = batch.length - 1; i >= 0; i--) {
    const t = batch[i]!.trichDan;
    if (t?.idTinGoc) return t as TrichDan & { idTinGoc: number };
  }
  return undefined;
}

/** `messages.id` của tin gốc mà batch đang trả lời */
export function idTinGocDuocTraLoi(batch: readonly Pick<ParsedMessage, "trichDan">[] | undefined): number | undefined {
  return tinGocDuocTraLoi(batch)?.idTinGoc;
}

export type ChonMuc<T> = { loai: "muc"; muc: T } | { loai: "het-han" } | { loai: "khong-tra-loi" };

/**
 * Mục mặc định khi model không truyền số thứ tự:
 * - tin được trả lời còn mục loại này -> mục đó;
 * - tin được trả lời TỪNG có (thẻ trong nội dung) mà nay hết -> "het-han";
 * - không trả lời tin nào, hoặc tin đó không có mục loại này -> "khong-tra-loi" (tool lấy mới nhất).
 */
export function chonMucCuaTinDuocTraLoi<T>(goc: { chu: string } | undefined, cuaTin: readonly T[], theLoai: RegExp): ChonMuc<T> {
  if (!goc) return { loai: "khong-tra-loi" };
  if (cuaTin[0] !== undefined) return { loai: "muc", muc: cuaTin[0] };
  return theLoai.test(goc.chu) ? { loai: "het-han" } : { loai: "khong-tra-loi" };
}

/** Trích dẫn của tin trả lời mới nhất trong batch, kể cả khi tin gốc KHÔNG tìm thấy trong lịch sử */
export function trichDanMoiNhat(batch: readonly Pick<ParsedMessage, "trichDan">[] | undefined): TrichDan | undefined {
  if (!batch) return undefined;
  for (let i = batch.length - 1; i >= 0; i--) {
    const t = batch[i]!.trichDan;
    if (t) return t;
  }
  return undefined;
}
