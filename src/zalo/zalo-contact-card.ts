import { tenNguoiGuiAnToan } from "../agent/user-message-line.js";

/**
 * Danh thiếp Zalo (`chat.recommended` + `action = "recommened.user"` - Zalo viết sai
 * chính tả "recommened", giữ nguyên) thành thẻ chữ cho dòng tin.
 *
 * Vì sao cần: parser cũ lấy `content.title` - chính là TÊN người được giới thiệu - như
 * chữ người gửi gõ. Model thấy một tin chỉ có "Bích Thu" và không biết đó là danh
 * thiếp; ca thật: một người gửi cùng danh thiếp 3 lần. Số điện thoại (nếu người gửi
 * cho kèm) nằm trong `description` dạng chuỗi JSON `{phone, qrCodeUrl}`.
 *
 * Tên là chuỗi người khác tự đặt: một dòng, bỏ ký tự ẩn, trần độ dài (cùng hàm với
 * tên người gửi) rồi đặt trong ngoặc kép JSON - nằm TRONG dòng của người gửi, không
 * thành một nhãn đứng riêng kiểu bot viết (cùng cách với tên tệp ở `ghiChuTep`).
 * Không đưa uid: model không dùng nó vào việc gì. Theo `zalo-archive-mcp`
 * (`zalo-contact-card.ts`) cho cách đọc trường.
 *
 * Module THUẦN.
 */

const ACTION_DANH_THIEP = "recommened.user";
const SDT_RE = /^[+\d][\d .-]{5,}$/;

function chuoi(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function docSdt(description: unknown): string {
  if (typeof description !== "string") return "";
  try {
    const j = JSON.parse(description) as unknown;
    if (!j || typeof j !== "object" || Array.isArray(j)) return "";
    const sdt = chuoi((j as Record<string, unknown>).phone);
    return SDT_RE.test(sdt) ? sdt : "";
  } catch {
    return "";
  }
}

/** Thẻ `[danh thiếp "Tên" - số điện thoại ...]`, hoặc null nếu không phải danh thiếp hợp lệ */
export function theDanhThiep(msgType: string, content: unknown): string | null {
  if (msgType !== "chat.recommended" || !content || typeof content !== "object" || Array.isArray(content)) return null;
  const c = content as Record<string, unknown>;
  if (c.action !== ACTION_DANH_THIEP) return null;
  // `params` là uid người được giới thiệu: chỉ dùng để xác nhận đây đúng là danh thiếp
  if (!/^\d+$/.test(chuoi(c.params))) return null;
  const ten = tenNguoiGuiAnToan(chuoi(c.title));
  if (!ten) return null;
  const sdt = docSdt(c.description);
  return sdt
    ? `[danh thiếp ${JSON.stringify(ten)} - số điện thoại ${sdt}]`
    : `[danh thiếp ${JSON.stringify(ten)}, không kèm số điện thoại]`;
}
