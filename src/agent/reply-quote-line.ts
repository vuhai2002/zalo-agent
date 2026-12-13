import type { TrichDan } from "../zalo/zalo-reply-quote-in.js";
import { NHAN_THONG_BAO_ZALO } from "../zalo/zalo-group-notice-history.js";
import { locKyTuAn } from "./tools/tag-ky-tu-an.js";
import { formatTimestamp, tenNguoiGuiAnToan } from "./user-message-line.js";

/**
 * Thẻ "đang trả lời tin nào" đứng đầu nội dung một tin trả lời, ví dụ:
 *   [trả lời tin của "Lan" lúc 11/12 09:30: "Họp lớp chuyển sang thứ Bảy"]
 *   [trả lời tin (chưa xác minh) của "Người lạ" lúc 11/12 09:30: "..."]
 *   [trả lời tin bạn gửi lúc 11/12 09:30: "..."]
 *
 * MỘT hàm cho cả dòng lịch sử, lượt hiện tại và tin chen - cùng một tin phải render y hệt ở
 * mọi chỗ (nếp `ghiChuTep`), không thì tiền tố chung giữa hai request bị cắt ngay tại đó.
 *
 * Tên người viết và đoạn trích là chữ của NGƯỜI KHÁC (có thể người lạ) nằm trong dòng người đang trả
 * lời. Cả hai qua `motDongAnToan`: gom về một dòng (không giả được header `[giờ] Tên:`), lọc ký tự ẩn,
 * nháy kép thành nháy đơn và ngoặc vuông thành ngoặc tròn - nằm trong cặp nháy kép của thẻ nên không
 * tự đóng được thẻ hay mở một thẻ giả. Nhãn "(chưa xác minh)" đứng TRƯỚC tên: đặt sau thì một cái tên
 * soạn khéo đẩy nhãn ra khỏi phần model đọc là người viết.
 */

/** Trần đoạn trích đưa model: đủ hiểu tin gốc (một thông báo ngắn, một câu hỏi) mà không chở nguyên bài dài */
export const TRAN_DOAN_TRICH = 300;

/** Cách phân biệt người lạ - khớp hình dạng `SenderTrust` của dòng lịch sử */
export type TinCayTacGia = { isUnverified: (senderId?: string) => boolean; phanBietNguoiLa?: boolean };

function motDongAnToan(s: string): string {
  return locKyTuAn(s)
    .replace(/[\p{Cc}\s]+/gu, " ")
    .replace(/"/g, "'")
    .replace(/\[/g, "(")
    .replace(/\]/g, ")")
    .trim();
}

export function doanTrich(chu: string): string {
  const kyTu = Array.from(motDongAnToan(chu));
  return kyTu.length <= TRAN_DOAN_TRICH ? kyTu.join("") : `${kyTu.slice(0, TRAN_DOAN_TRICH).join("").trimEnd()}...`;
}

/**
 * Người viết tin gốc chưa xác minh: cùng luật nhãn `[chưa xác minh]` của dòng lịch sử, tính theo
 * allowlist HIỆN TẠI. Chỉ chế độ danh sách. Không biết người viết thì coi là chưa xác minh (dữ liệu
 * mới, không phải dòng cũ thiếu cột), và tin gốc là thông báo Zalo thì luôn mang nhãn.
 */
export function tacGiaChuaXacMinh(t: TrichDan, trust: TinCayTacGia | undefined): boolean {
  if (!trust?.phanBietNguoiLa || t.laBot) return false;
  return !t.nguoiId || trust.isUnverified(t.nguoiId) || t.chu.startsWith(NHAN_THONG_BAO_ZALO);
}

function gioGui(ts: number | null, timeZone: string): string {
  if (!ts) return "";
  const d = new Date(ts);
  // formatTimestamp trả "[dd/mm hh:mm]" - bỏ ngoặc để thẻ chỉ có MỘT cặp ngoặc vuông
  return Number.isNaN(d.getTime()) ? "" : formatTimestamp(d.toISOString(), timeZone).replace(/^\[|\]$/g, "");
}

export function theTraLoi(t: TrichDan, timeZone: string, trust?: TinCayTacGia): string {
  const ten = motDongAnToan(tenNguoiGuiAnToan(t.ten));
  const ai = t.laBot
    ? "tin bạn gửi"
    : `tin${tacGiaChuaXacMinh(t, trust) ? " (chưa xác minh)" : ""} của ${ten ? `"${ten}"` : "một người"}`;
  const gio = gioGui(t.ts, timeZone);
  const doan = doanTrich(t.chu);
  return `[trả lời ${ai}${gio ? ` lúc ${gio}` : ""}: ${doan ? `"${doan}"` : "(tin không có chữ - ảnh, tệp hoặc sticker)"}]`;
}

/** Ghép thẻ trả lời lên đầu nội dung (đã dựng định dạng) của một tin; không trích dẫn thì giữ nguyên */
export function ganTheTraLoi(noiDung: string, t: TrichDan | undefined, timeZone: string, trust?: TinCayTacGia): string {
  return t ? `${theTraLoi(t, timeZone, trust)}\n${noiDung}` : noiDung;
}
