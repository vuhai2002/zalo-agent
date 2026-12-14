import type { StoredMessage } from "../conversation/history-store.js";
import type { TrichDan } from "../zalo/zalo-reply-quote-in.js";

/**
 * Ảnh nào được gửi PIXEL cho model ở lượt này. Thuần: số token mỗi ảnh do bên gọi tiêm
 * (`tokenAnhDaLuu` đọc cỡ trong byte đầu của tệp đã lưu).
 *
 * Ngân sách theo TOKEN chứ không theo số tấm: token của ảnh tỉ lệ thẳng với số điểm ảnh (~850 điểm
 * ảnh/token, đo qua router), nên 20 tấm chụp màn hình nhỏ và 20 tấm ảnh chụp lớn khác nhau cả chục lần.
 *
 * Thứ tự ưu tiên:
 *   1. Ảnh của LƯỢT HIỆN TẠI: ảnh của tin được trả lời trước (người ta trỏ đúng ảnh đó), rồi ảnh của
 *      các tin trong lượt từ MỚI về cũ - CÙNG chiều với lịch sử, để lượt sau (khi các dòng này đã thành
 *      lịch sử) chọn ra đúng tập ảnh lượt này đã gửi: chọn xuôi một chiều, ngược một chiều thì chùm vượt
 *      ngân sách đổi hẳn tập ảnh model thấy giữa hai lượt và lệch tiền tố cache. Tấm không vừa đánh dấu
 *      `vuot-luot` để lượt nói rõ.
 *   2. Ảnh lịch sử, từ MỚI về cũ, tới khi hết ngân sách hoặc chạm trần số tấm - DỪNG ở tấm đầu tiên
 *      không vừa, không nhặt tấm nhỏ hơn phía sau: tập ảnh có pixel phải là một khoảng liền theo thời
 *      gian, để ảnh mới tới chỉ đẩy ảnh cũ nhất ra (ổn định cho cache tiền tố của router).
 */
export type TrangThaiAnh = "pixel" | "het-han" | "ngoai-ngan-sach" | "vuot-luot";

/** Đường dẫn ảnh đã lưu của tin GỐC mà một tin trả lời trỏ tới (rỗng = tin gốc không có ảnh / không tìm thấy) */
export type TraAnhTinGoc = (trichDan: TrichDan) => string[];

/** Ảnh của một dòng tin theo đúng thứ tự sẽ hiển thị: ảnh của tin được trả lời trước, rồi ảnh của chính tin */
export function anhCuaDong(m: Pick<StoredMessage, "images" | "trichDan">, anhTinGoc?: TraAnhTinGoc): string[] {
  const goc = m.trichDan && anhTinGoc ? anhTinGoc(m.trichDan) : [];
  return [...goc, ...(m.images ?? [])];
}

export function lapKeHoachAnh(p: {
  luot: Pick<StoredMessage, "images" | "trichDan">[];
  lichSu: Pick<StoredMessage, "role" | "images" | "trichDan">[];
  anhTinGoc?: TraAnhTinGoc;
  /** 0 = không giới hạn token (chỉ còn trần số tấm lịch sử) */
  nganSachToken: number;
  tranAnhLichSu: number;
  tokenCua: (relPath: string) => number | null;
}): Map<string, TrangThaiAnh> {
  const keHoach = new Map<string, TrangThaiAnh>();
  let daDung = 0;
  const vua = (t: number) => p.nganSachToken <= 0 || daDung + t <= p.nganSachToken;

  const xetLuot = (duongDan: string) => {
    if (keHoach.has(duongDan)) return;
    const t = p.tokenCua(duongDan);
    if (t === null) keHoach.set(duongDan, "het-han");
    else if (vua(t)) {
      keHoach.set(duongDan, "pixel");
      daDung += t;
    } else keHoach.set(duongDan, "vuot-luot");
  };
  for (const m of p.luot) if (m.trichDan && p.anhTinGoc) p.anhTinGoc(m.trichDan).forEach(xetLuot);
  for (let i = p.luot.length - 1; i >= 0; i--) [...(p.luot[i]!.images ?? [])].reverse().forEach(xetLuot);

  let soTam = 0;
  let dung = false;
  for (let i = p.lichSu.length - 1; i >= 0; i--) {
    const m = p.lichSu[i]!;
    if (m.role !== "user") continue;
    for (const duongDan of [...anhCuaDong(m, p.anhTinGoc)].reverse()) {
      if (keHoach.has(duongDan)) continue;
      if (dung) {
        keHoach.set(duongDan, "ngoai-ngan-sach");
        continue;
      }
      const t = p.tokenCua(duongDan);
      if (t === null) keHoach.set(duongDan, "het-han");
      else if (soTam < p.tranAnhLichSu && vua(t)) {
        keHoach.set(duongDan, "pixel");
        daDung += t;
        soTam++;
      } else {
        dung = true;
        keHoach.set(duongDan, "ngoai-ngan-sach");
      }
    }
  }
  return keHoach;
}
