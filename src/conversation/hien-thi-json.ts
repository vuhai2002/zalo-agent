import type { HienThiTin } from "../zalo/hien-thi-tin-den.js";

/**
 * Mã hóa / giải mã cột `messages.hien_thi` (JSON `HienThiTin`, chỉ dashboard đọc). Đọc lại chỉ kiểm
 * phải là object - từng trường do trang web tự kiểm khi vẽ; dòng hỏng coi như không có, không ném.
 *
 * Module THUẦN.
 */
export function hienThiSangJson(h: HienThiTin | undefined): string | null {
  return h && Object.keys(h).length > 0 ? JSON.stringify(h) : null;
}

export function hienThiTuJson(raw: string | null | undefined): HienThiTin | undefined {
  if (!raw) return undefined;
  try {
    const o = JSON.parse(raw) as unknown;
    return o && typeof o === "object" && !Array.isArray(o) ? (o as HienThiTin) : undefined;
  } catch {
    return undefined;
  }
}
