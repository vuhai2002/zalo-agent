import { tenNguoiGuiAnToan } from "../agent/user-message-line.js";

/**
 * Thông báo hệ thống của nhóm ĐÁNG GIỮ trong lịch sử: lúc TẠO / KHÓA bình chọn (`group.poll`)
 * và thẻ nhắc hẹn của nhóm tới giờ (`chat.ecard` + `act = "remind_topic"`).
 *
 * Vì sao cần: mọi thông báo hệ thống bị bỏ hẳn (`zalo-system-notice.ts`) - đúng với ghim tin,
 * kết bạn, cuộc gọi, nhưng làm lịch sử mất câu hỏi bình chọn và tên/giờ hẹn; người dùng hỏi
 * "chốt bình chọn chưa", "mấy giờ họp" thì bot không biết gì. Dòng trả về được GHI vào lịch
 * sử nhưng KHÔNG gây lượt trả lời (allowlist trả `recordOnly`).
 *
 * Bỏ phiếu / đổi phiếu / chia sẻ: KHÔNG ghi - mỗi lượt bỏ phiếu là một tin, ghi hết là tràn
 * lịch sử bằng những dòng lặp. Thẻ ecard khác (kết bạn, sinh nhật): không ghi.
 *
 * Câu hỏi và tên hẹn là chuỗi người khác đặt: đi qua cùng lớp làm sạch với tên người gửi (một
 * dòng, lọc ký tự ẩn, có trần) - không giả được dòng tin hay dòng hệ thống khác.
 *
 * Hình dạng dữ liệu đối chiếu kho lưu trữ tin thật của chủ bot: `content.action` là
 * create/vote/update/close/share, câu hỏi ở `content.params.question` (params là chuỗi JSON);
 * thẻ nhắc hẹn có `title` ("⏰ <tên hẹn>"), `description` (giờ) và
 * `params.actions[].data.act = "remind_topic"`.
 *
 * Module THUẦN.
 */

const NHAN = "[thông báo Zalo]";

function docObject(v: unknown): Record<string, unknown> | null {
  if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  if (typeof v !== "string") return null;
  try {
    const o = JSON.parse(v) as unknown;
    return o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const sach = (v: unknown): string => (typeof v === "string" || typeof v === "number" ? tenNguoiGuiAnToan(String(v)) : "");

const HANH_DONG_BINH_CHON: Record<string, string> = {
  create: "tạo cuộc bình chọn",
  close: "khóa cuộc bình chọn",
};

/** Dòng ghi lịch sử cho thông báo đáng giữ; `null` với mọi thông báo khác */
export function dongThongBaoNhom(msgType: string, content: unknown): string | null {
  const c = docObject(content);
  if (!c) return null;

  if (msgType === "group.poll") {
    const hanhDong = HANH_DONG_BINH_CHON[typeof c.action === "string" ? c.action : ""];
    if (!hanhDong) return null;
    const cauHoi = sach(docObject(c.params)?.question);
    return cauHoi ? `${NHAN} ${hanhDong}: "${cauHoi}"` : `${NHAN} ${hanhDong}`;
  }

  if (msgType === "chat.ecard") {
    const params = docObject(c.params);
    const actions = Array.isArray(params?.actions) ? (params.actions as unknown[]) : [];
    if (!actions.some((a) => docObject(docObject(a)?.data)?.act === "remind_topic")) return null;
    const ten = sach(c.title) || "Nhắc hẹn";
    const gio = sach(c.description);
    return `${NHAN} tới giờ hẹn của nhóm: "${ten}"${gio ? ` (${gio})` : ""}`;
  }

  return null;
}
