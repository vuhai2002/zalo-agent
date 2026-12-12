/**
 * Định dạng chữ của một tin Zalo (đậm, màu, tiêu đề...) ở dạng LƯU ĐƯỢC: mảng span
 * `{start, len, st}` mỗi span MỘT mã kiểu của Zalo, offset theo đơn vị UTF-16 trên
 * đúng chuỗi `content` đã lưu.
 *
 * Vì sao lưu: lịch sử từng chỉ giữ chữ trơn. Bot tô đỏ tiêu đề, cam các nhãn; lượt
 * sau được bảo "thêm xanh lá cho đoạn thơ, giữ nguyên màu gốc" thì model không có
 * cách nào biết màu gốc - người dùng phải ra lệnh 3 lần (ca thật). Tin người dùng gửi
 * có màu (`webchat` + `action="rtf"`) cũng mất `styles` y như vậy.
 *
 * Nguồn vào là dữ liệu NGƯỜI KHÁC gửi (tin rtf) hoặc cột DB: chỉ nhận đúng các mã
 * dựng lại được thành cú pháp của bot (`dinh-dang-sang-cu-phap-bot.ts`), offset phải
 * là số nguyên nằm trong chữ, trần 500 span (theo `zalo-archive-mcp`
 * `message-text-styles.ts`). Mã lạ bị bỏ - không bao giờ thành thứ gì khác.
 *
 * Module THUẦN.
 */

export const MA_KIEU = ["b", "i", "u", "s", "c_db342e", "c_f27806", "c_f7b503", "c_15a85f", "f_18", "f_20", "lst_1", "lst_2"] as const;
export type MaKieu = (typeof MA_KIEU)[number];
export type KieuChu = { start: number; len: number; st: MaKieu };

const MA_HOP_LE: ReadonlySet<string> = new Set(MA_KIEU);
const TRAN_SPAN = 500;

/**
 * Chuẩn hóa mảng span bất kỳ (style của Zalo, style bot vừa gửi, JSON đọc từ DB) về
 * `KieuChu[]` cắt gọn trong chữ dài `doDai`. Một span nhiều mã (`"f_18,b,c_db342e"`
 * của tin rtf) tách thành nhiều span một mã.
 */
export function chuanHoaKieuChu(raw: unknown, doDai: number): KieuChu[] {
  if (!Array.isArray(raw)) return [];
  const ra: KieuChu[] = [];
  for (const muc of raw.slice(0, TRAN_SPAN)) {
    const s = muc as { start?: unknown; len?: unknown; st?: unknown } | null;
    const start = Number(s?.start);
    const len = Number(s?.len);
    if (!Number.isInteger(start) || !Number.isInteger(len) || start < 0 || len <= 0 || typeof s?.st !== "string") continue;
    const het = Math.min(start + len, doDai);
    if (start >= het) continue;
    for (const ma of s.st.split(",").map((m) => m.trim().toLowerCase())) {
      if (MA_HOP_LE.has(ma)) ra.push({ start, len: het - start, st: ma as MaKieu });
      // Trần tính trên span ĐẦU RA: tách mã gộp xong mới đếm thì lượt hiện tại (chưa qua
      // DB) và lượt sau (đọc lại từ DB, chuẩn hóa lần hai) cùng một bộ span - lệch nhau
      // là mất màu ở lượt sau và vỡ tiền tố prompt cache. Chuẩn hóa lần hai không đổi gì.
      if (ra.length >= TRAN_SPAN) return ra;
    }
  }
  return ra;
}

/**
 * Định dạng của tin đến dạng rtf: `content.params` là CHUỖI JSON `{"styles":[...]}`
 * tính trên `content.title`. Không phải rtf, JSON hỏng, không có `styles` -> rỗng.
 */
export function docKieuChuTinDen(msgType: string, content: unknown, text: string): KieuChu[] {
  if (msgType !== "webchat" || !content || typeof content !== "object" || Array.isArray(content)) return [];
  const c = content as Record<string, unknown>;
  if (c.action !== "rtf" || typeof c.params !== "string") return [];
  try {
    const p = JSON.parse(c.params) as { styles?: unknown } | null;
    return chuanHoaKieuChu(p?.styles, text.length);
  } catch {
    return [];
  }
}

/**
 * Dời span theo phần khoảng trắng ĐẦU bị cắt: chữ lưu vào lịch sử và chữ của lượt
 * hiện tại đều là `${text}...`.trim(), nên offset tính trên `text` phải lùi đúng bằng
 * số ký tự trắng đầu bị bỏ. Span nằm trọn trong phần bị cắt thì bỏ.
 */
export function kieuChoChuDaCat(kieu: readonly KieuChu[], text: string): KieuChu[] {
  const dau = text.length - text.trimStart().length;
  if (dau === 0) return [...kieu];
  const ra: KieuChu[] = [];
  for (const k of kieu) {
    const start = Math.max(0, k.start - dau);
    const het = k.start + k.len - dau;
    if (het > start) ra.push({ start, len: het - start, st: k.st });
  }
  return ra;
}

/** JSON cho cột `messages.dinh_dang` - null khi không có gì để lưu */
export function kieuChuSangJson(kieu: readonly { start: number; len: number; st: string }[] | undefined, doDai: number): string | null {
  const sach = chuanHoaKieuChu(kieu ?? [], doDai);
  return sach.length > 0 ? JSON.stringify(sach) : null;
}

/** Đọc cột `messages.dinh_dang` - hỏng hay rỗng thì như không có */
export function kieuChuTuJson(json: string | null, doDai: number): KieuChu[] | undefined {
  if (!json) return undefined;
  try {
    const kieu = chuanHoaKieuChu(JSON.parse(json), doDai);
    return kieu.length > 0 ? kieu : undefined;
  } catch {
    return undefined;
  }
}
