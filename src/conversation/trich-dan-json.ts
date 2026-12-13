import type { TrichDan } from "../zalo/zalo-reply-quote-in.js";

/**
 * Mã hóa / giải mã cột `messages.trich_dan` (JSON của `TrichDan`). Đọc lại thì KIỂM từng
 * trường: dòng hỏng (sửa tay, bản cũ khác hình dạng) coi như không có trích dẫn, không ném -
 * một dòng hỏng không được làm chết cả lượt đọc lịch sử.
 *
 * Module THUẦN.
 */

export function trichDanSangJson(t: TrichDan | undefined): string | null {
  return t ? JSON.stringify(t) : null;
}

export function trichDanTuJson(raw: string | null | undefined): TrichDan | undefined {
  if (!raw) return undefined;
  let o: unknown;
  try {
    o = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!o || typeof o !== "object" || Array.isArray(o)) return undefined;
  const r = o as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  if (typeof r.chu !== "string" || typeof r.laBot !== "boolean") return undefined;
  return {
    msgIdGoc: str(r.msgIdGoc),
    nguoiId: str(r.nguoiId),
    ten: str(r.ten),
    chu: r.chu,
    // Dòng ghi trước khi có kiểm khoảng (hoặc sửa tay) có thể mang giờ vô lý - new Date() trên số đó NÉM
    ts: typeof r.ts === "number" && Number.isFinite(r.ts) && r.ts >= 1e12 && r.ts <= 8.64e15 ? r.ts : null,
    laBot: r.laBot,
    ...(typeof r.idTinGoc === "number" && Number.isInteger(r.idTinGoc) && r.idTinGoc > 0 ? { idTinGoc: r.idTinGoc } : {}),
  };
}
