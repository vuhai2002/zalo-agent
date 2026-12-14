import { soTuLoiKhai } from "./zalo-reply-quote-in.js";

/**
 * Chùm ảnh Zalo (người dùng chọn nhiều ảnh gửi một lần, tối đa ~50): KHÔNG phải một tin nhiều ảnh mà là
 * nhiều tin `chat.photo` riêng (lẫn được `chat.video.msg`), mỗi tin một ảnh, cùng mang trong
 * `content.params`: `is_group_layout = 1`, `group_layout_id` (mã chùm), `id_in_group` (vị trí, từ 0),
 * `total_item_in_group`. Đo trên kho archive (23.686 chùm): 57% tới LỆCH thứ tự, tin đầu - tin cuối
 * trung vị 0,3s nhưng p90 3,2s và p99 24s - nên bộ gộp tin phải biết chùm đã đủ tấm chưa.
 *
 * Dùng chung cho bot (bộ gộp tin, nhãn "ảnh 3/12") và dashboard (khung lưới). Mọi số do client người
 * gửi tự khai: chỉ nhận số hữu hạn, tổng kẹp về [1, TRAN_TONG] để một tin soạn tay không bắt bộ gộp
 * chờ một chùm "10 nghìn ảnh".
 */
export type ChumAnh = { id: string; viTri: number; tong: number };

/** Zalo cho chọn tối đa 50 ảnh một lần (archive: lớn nhất 51); dư ra một chút cho tin video lẫn vào */
export const TRAN_TONG_CHUM = 60;

export function docChumAnh(p: Record<string, unknown>): ChumAnh | undefined {
  const id = p.group_layout_id;
  if (soTuLoiKhai(p.is_group_layout) !== 1 || (typeof id !== "number" && typeof id !== "string")) return undefined;
  const ma = String(id).slice(0, 64);
  if (ma === "") return undefined;
  const viTri = soTuLoiKhai(p.id_in_group);
  const tong = soTuLoiKhai(p.total_item_in_group);
  const tongHopLe = Number.isFinite(tong) && tong >= 1 ? Math.min(Math.floor(tong), TRAN_TONG_CHUM) : 1;
  const viTriHopLe = Number.isFinite(viTri) && viTri >= 0 ? Math.min(Math.floor(viTri), tongHopLe - 1) : 0;
  return { id: ma, viTri: viTriHopLe, tong: tongHopLe };
}

/** Nhãn đọc cho model: "ảnh 3/12 của chùm" (vị trí đếm từ 1 như người đọc) */
export function nhanViTriTrongChum(c: ChumAnh): string {
  return `${c.viTri + 1}/${c.tong}`;
}

/**
 * Xếp các tấm của cùng một chùm theo vị trí người gửi sắp, đặt cả chùm ở chỗ tấm đầu tiên tới; tin
 * không thuộc chùm giữ nguyên chỗ. Ổn định và tất định: CÙNG hàm cho dòng lịch sử lẫn tin của lượt
 * hiện tại, để lượt sau dựng lại đúng thứ tự lượt này đã gửi model (khớp tiền tố cache).
 */
export function xepChumTheoViTri<T extends { chumAnh?: ChumAnh }>(ds: T[]): T[] {
  const theoChum = new Map<string, T[]>();
  for (const m of ds) if (m.chumAnh) theoChum.set(m.chumAnh.id, [...(theoChum.get(m.chumAnh.id) ?? []), m]);
  if (theoChum.size === 0) return ds;
  const daXep = new Set<string>();
  const ra: T[] = [];
  for (const m of ds) {
    if (!m.chumAnh) {
      ra.push(m);
      continue;
    }
    if (daXep.has(m.chumAnh.id)) continue;
    daXep.add(m.chumAnh.id);
    ra.push(...[...theoChum.get(m.chumAnh.id)!].sort((a, b) => a.chumAnh!.viTri - b.chumAnh!.viTri));
  }
  return ra;
}
