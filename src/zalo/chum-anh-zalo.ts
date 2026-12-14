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
 * Xếp các tấm của cùng một chùm theo vị trí người gửi sắp (57% chùm tới lệch thứ tự). Chỉ sắp trong một
 * ĐOẠN LIỀN các tấm cùng (người gửi, mã chùm): không kéo tấm vượt qua câu trả lời của bot hay tin người
 * khác - kéo qua là đổi thứ tự lịch sử (lệch tiền tố cache, model tưởng mình đã thấy tấm đó trước khi
 * trả lời), và mã chùm do client tự khai nên người lạ khai TRÙNG mã chùm của chủ bot là đẩy được dòng
 * của mình lên chỗ khác. Ổn định và tất định: CÙNG hàm cho dòng lịch sử lẫn tin của lượt hiện tại.
 */
export function xepChumTheoViTri<T extends { chumAnh?: ChumAnh; senderId?: string }>(ds: T[]): T[] {
  const khoa = (m: T) => (m.chumAnh ? `${m.senderId ?? ""}\u0000${m.chumAnh.id}` : null);
  const ra: T[] = [];
  for (let i = 0; i < ds.length; ) {
    const k = khoa(ds[i]!);
    let j = i + 1;
    if (k !== null) while (j < ds.length && khoa(ds[j]!) === k) j++;
    const doan = ds.slice(i, j);
    ra.push(...(k !== null && doan.length > 1 ? doan.sort((a, b) => a.chumAnh!.viTri - b.chumAnh!.viTri) : doan));
    i = j;
  }
  return ra;
}
