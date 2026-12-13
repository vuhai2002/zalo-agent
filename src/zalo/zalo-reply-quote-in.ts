/**
 * Đọc khối TRÍCH DẪN của tin trả lời (người dùng bấm "Trả lời" một tin) từ data zca-js.
 *
 * Vì sao cần: thiếu nó, câu "đổi thành 10h nhé" trả lời một thông báo từ 2 ngày trước tới
 * model như một câu cụt - người đọc Zalo thấy rõ tin được trả lời, bot thì không.
 *
 * Hình dạng (`TQuote` của zca-js, `src/models/Message.ts`): `ownerId` (người viết tin gốc),
 * `globalMsgId` (mã tin gốc - khớp `msgId` của chính tin đó lúc nó tới), `msg` (chữ tin gốc),
 * `attach` (chuỗi JSON khi tin gốc là link/tệp), `fromD` (tên hiển thị người viết), `ts`.
 * Đối chiếu repo `zalo-archive-mcp` (`message-quote-preview.ts`): tin gốc là link thì chữ
 * nằm trong `attach` (title, href), `msg` để trống.
 *
 * MỌI trường của khối trích dẫn do CLIENT người trả lời tự khai (zca-js `sendMessage.ts`: `qmsgOwner`,
 * `qmsgId`, `qmsg`, `qmsgTs` đều lấy từ caller) - không phải máy chủ Zalo sinh. Nên: tin gốc tìm thấy
 * trong lịch sử của bot thì người viết, tên, giờ, nội dung đều lấy từ DÒNG LỊCH SỬ (`ganTinGocTuLichSu`);
 * không thấy thì dùng lời khai nhưng `ts` phải nằm trong khoảng hợp lý.
 *
 * Module THUẦN: không env, không DB, không log.
 */

export type TrichDan = {
  /** Mã tin gốc (globalMsgId) - rỗng khi Zalo không gửi */
  msgIdGoc: string;
  /** Người viết tin gốc */
  nguoiId: string;
  /** Tên hiển thị người viết tin gốc (chuỗi người dùng tự đặt - chưa làm sạch) */
  ten: string;
  /** Chữ tin gốc; rỗng = tin không có chữ (ảnh, sticker, tệp...) */
  chu: string;
  /** Giờ gửi tin gốc (ms) */
  ts: number | null;
  /** Tin gốc do chính tài khoản bot gửi */
  laBot: boolean;
  /**
   * `messages.id` của tin gốc khi tìm thấy trong lịch sử bot - tool đọc tệp/ảnh/nghe dùng để chọn
   * ĐÚNG tệp của tin được trả lời thay vì tệp mới nhất. Không có = tin gốc không nằm trong lịch sử.
   */
  idTinGoc?: number;
};

/** Giờ tin gốc hợp lệ: sau 2001 và không quá 5 phút sau lúc nhận - ngoài khoảng đó là lời khai rác */
const TS_SOM_NHAT = 1_000_000_000_000;
const TRE_TOI_DA_MS = 5 * 60_000;

/**
 * Số từ dữ liệu người gửi khai: CHỈ nhận number / string. `Number()` trên object có `toString` hỏng
 * (vd `{toString: 1}`) NÉM - một tin soạn khéo là đủ rơi cả khung tin của listener.
 */
export function soTuLoiKhai(v: unknown): number {
  return typeof v === "number" ? v : typeof v === "string" ? Number(v) : Number.NaN;
}

export function tsHopLe(v: unknown, nhanLucMs: number): number | null {
  const n = soTuLoiKhai(v);
  return Number.isFinite(n) && n >= TS_SOM_NHAT && n <= nhanLucMs + TRE_TOI_DA_MS ? Math.trunc(n) : null;
}

/** Trần lưu chữ tin gốc - đoạn đưa model còn cắt ngắn hơn nữa, đây chỉ chặn dòng DB phình */
const TRAN_LUU = 2000;

const chuoi = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

/**
 * Loại tin gốc theo `cliMsgType` của khối trích dẫn. Đo trên kho Zalo thật (3000 tin trả lời):
 * 1 chữ, 32 ảnh, 44 video, 46 tệp, 38 link, 31 thoại, 36 sticker; mọi loại trừ chữ đều để `msg`
 * TRỐNG, thông tin nằm trong `attach`.
 */
const NHAN_LOAI: Record<number, string> = { 32: "ảnh", 44: "video", 31: "tin nhắn thoại", 36: "sticker" };
const LOAI_TEP = 46;
const LOAI_LINK = 38;

const laLink = (s: string) => /^https?:\/\//i.test(s);

/**
 * Chữ của tin gốc không phải tin chữ, dựng từ `attach` theo loại. Chỉ tin LINK mới lấy URL - ảnh,
 * video, tệp cũng có `href` nhưng đó là đường dẫn CDN của chính tệp, không phải nội dung để đọc.
 */
function chuTuAttach(attach: unknown, loai: number): string {
  let o: unknown = attach;
  if (typeof attach === "string") {
    try {
      o = attach ? JSON.parse(attach) : null;
    } catch {
      o = null;
    }
  }
  const c = o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, unknown>) : {};
  const tieuDe = chuoi(c.title).trim();
  const coTieuDe = tieuDe && tieuDe !== "undefined";
  if (loai === LOAI_TEP) return coTieuDe ? `[tệp "${tieuDe}"]` : "[tệp]";
  const nhan = NHAN_LOAI[loai];
  if (nhan) {
    // Ảnh/video có chú thích thì Zalo để nó ở `description` hoặc `title`
    const chuThich = [tieuDe, chuoi(c.description).trim()].find((x) => x && x !== "undefined" && !laLink(x));
    return chuThich ? `[${nhan}] ${chuThich}` : `[${nhan}]`;
  }
  // Link (38) hoặc loại chưa biết: tiêu đề người gửi gõ, không có thì chính link (chỉ http/https)
  const href = chuoi(c.href).trim();
  const link = loai === LOAI_LINK && laLink(href) ? href : "";
  // Giống `chuTinLink`: chỉ nối link khi chữ gõ CHƯA có link nào - KHÔNG so với `href` (đích cuối sau
  // chuyển hướng, so chuỗi sẽ nối thêm link người gửi chưa từng gõ)
  if (coTieuDe) return link && !/https?:\/\//i.test(tieuDe) ? `${tieuDe} ${link}` : tieuDe;
  return link;
}

export function docTrichDan(data: unknown, selfId: string, nhanLucMs: number = Date.now()): TrichDan | undefined {
  if (!data || typeof data !== "object") return undefined;
  const q = (data as Record<string, unknown>).quote;
  if (!q || typeof q !== "object" || Array.isArray(q)) return undefined;
  const o = q as Record<string, unknown>;
  const nguoiId = chuoi(o.ownerId).trim();
  const msgIdGoc = chuoi(o.globalMsgId).trim();
  // Không biết người viết lẫn tin gốc thì khối trích dẫn không nói được gì
  if (!nguoiId && !msgIdGoc) return undefined;
  const chu = (chuoi(o.msg).trim() || chuTuAttach(o.attach, soTuLoiKhai(o.cliMsgType))).slice(0, TRAN_LUU);
  const ts = tsHopLe(o.ts, nhanLucMs);
  return {
    msgIdGoc: msgIdGoc === "0" ? "" : msgIdGoc,
    nguoiId,
    ten: chuoi(o.fromD).trim(),
    chu,
    ts,
    laBot: Boolean(selfId) && nguoiId === selfId,
  };
}

/** Dòng lịch sử của tin gốc (tra theo `msg_id`) */
export type DongTinGoc = { id: number; role: "user" | "assistant"; senderId?: string; senderName?: string; content: string; createdAt: string };

/**
 * Tin gốc còn trong lịch sử của bot (khớp `msg_id`): người viết, tên, giờ, nội dung lấy từ DÒNG LỊCH SỬ -
 * đúng cái bot đã thấy (kể cả thẻ tệp mà `quote.msg` để trống), và KHÔNG tin lời khai của client cho
 * những trường quyết định nhãn tin cậy.
 */
export function ganTinGocTuLichSu(t: TrichDan, goc: DongTinGoc | undefined): TrichDan {
  if (!goc) return t;
  const ts = Date.parse(goc.createdAt);
  return {
    ...t,
    idTinGoc: goc.id,
    nguoiId: goc.role === "user" ? (goc.senderId ?? "") : t.nguoiId,
    ten: goc.role === "user" ? goc.senderName || t.ten : t.ten,
    chu: goc.content.slice(0, TRAN_LUU) || t.chu,
    ts: Number.isFinite(ts) ? ts : t.ts,
    laBot: goc.role === "assistant",
  };
}
