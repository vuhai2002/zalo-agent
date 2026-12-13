import type { TrichDan } from "../zalo/zalo-reply-quote-in.js";
import { locKyTuAn } from "./tools/tag-ky-tu-an.js";
import { formatTimestamp, tenNguoiGuiAnToan } from "./user-message-line.js";

/**
 * Thẻ "đang trả lời tin nào" đứng đầu nội dung một tin trả lời, ví dụ:
 *   [trả lời tin của Lan lúc 11/12 09:30: "Họp lớp chuyển sang thứ Bảy"]
 *   [trả lời tin bạn gửi lúc 11/12 09:30: "..."]
 *
 * MỘT hàm cho cả dòng lịch sử, lượt hiện tại và tin chen - cùng một tin phải render y hệt ở
 * mọi chỗ (nếp `ghiChuTep`), không thì tiền tố chung giữa hai request bị cắt ngay tại đó.
 *
 * Đoạn trích là chữ của NGƯỜI KHÁC (có thể người lạ) nằm trong dòng người đang trả lời:
 * gom về một dòng (không giả được dòng tin / header `[giờ] Tên:`), lọc ký tự ẩn, nháy kép
 * thành nháy đơn (không tự đóng được cặp ngoặc của thẻ), trần độ dài; tên người viết qua
 * `tenNguoiGuiAnToan`; người viết ngoài allowlist ghi rõ "(chưa xác minh)".
 */

/** Trần đoạn trích đưa model: đủ hiểu tin gốc (một thông báo ngắn, một câu hỏi) mà không chở nguyên bài dài */
export const TRAN_DOAN_TRICH = 300;

export function doanTrich(chu: string): string {
  const motDong = locKyTuAn(chu).replace(/[\p{Cc}\s]+/gu, " ").replace(/"/g, "'").trim();
  const kyTu = Array.from(motDong);
  return kyTu.length <= TRAN_DOAN_TRICH ? motDong : `${kyTu.slice(0, TRAN_DOAN_TRICH).join("").trimEnd()}...`;
}

export function theTraLoi(t: TrichDan, timeZone: string): string {
  const ten = tenNguoiGuiAnToan(t.ten);
  const ai = t.laBot ? "tin bạn gửi" : `tin của ${ten || "một người"}${t.chuaXacMinh ? " (chưa xác minh)" : ""}`;
  // formatTimestamp trả "[dd/mm hh:mm]" - bỏ ngoặc để thẻ chỉ có MỘT cặp ngoặc vuông
  const gio = t.ts ? formatTimestamp(new Date(t.ts).toISOString(), timeZone).replace(/^\[|\]$/g, "") : "";
  const doan = doanTrich(t.chu);
  return `[trả lời ${ai}${gio ? ` lúc ${gio}` : ""}: ${doan ? `"${doan}"` : "(tin không có chữ - ảnh, tệp hoặc sticker)"}]`;
}

/** Ghép thẻ trả lời lên đầu nội dung (đã dựng định dạng) của một tin; không trích dẫn thì giữ nguyên */
export function ganTheTraLoi(noiDung: string, t: TrichDan | undefined, timeZone: string): string {
  return t ? `${theTraLoi(t, timeZone)}\n${noiDung}` : noiDung;
}
