import { locKyTuAn } from "../agent/tools/tag-ky-tu-an.js";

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
 * Câu hỏi và tên hẹn là chuỗi người khác đặt: làm sạch như tên người gửi (`tenNguoiGuiAnToan` -
 * một dòng, lọc ký tự ẩn) nhưng trần 300 ký tự thay vì 100: kho lưu trữ có câu hỏi dài 195 ký tự,
 * trần của tên cắt mất đuôi câu hỏi.
 *
 * Hình dạng dữ liệu đối chiếu kho lưu trữ tin thật của chủ bot: `content.action` là
 * create/vote/update/close/share, câu hỏi ở `content.params.question` (params là chuỗi JSON);
 * thẻ nhắc hẹn có `title` ("⏰ <tên hẹn>"), `description` (giờ) và
 * `params.actions[].data.act = "remind_topic"`.
 *
 * Module THUẦN.
 */

/**
 * Tiền tố của mọi dòng thông báo ghi lịch sử. `history-to-model-messages.ts` dựa vào nó để gắn
 * nhãn `[chưa xác minh]` cho dòng thông báo (chế độ allowlist danh sách): chữ trong thông báo
 * KHÔNG chắc của người đứng tên dòng - người khóa bình chọn không phải người viết câu hỏi, tên
 * hẹn có thể do người khác sửa. Người tin cậy gõ đúng tiền tố này chỉ bị gắn nhãn thừa - vô hại.
 */
export const NHAN_THONG_BAO_ZALO = "[thông báo Zalo]";
const NHAN = NHAN_THONG_BAO_ZALO;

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

const TRAN_KY_TU = 300;

function sach(v: unknown): string {
  if (typeof v !== "string" && typeof v !== "number") return "";
  // Gom mọi khoảng trắng + ký tự điều khiển thành MỘT dấu cách: không còn cách nào sang dòng mới
  // Ngoặc kép đổi thành nháy đơn: chuỗi nằm trong cặp "..." của dòng, không được tự đóng nó
  const motDong = locKyTuAn(String(v)).replace(/[\p{Cc}\s]+/gu, " ").replace(/"/g, "'").trim();
  const kyTu = Array.from(motDong);
  return kyTu.length <= TRAN_KY_TU ? motDong : `${kyTu.slice(0, TRAN_KY_TU).join("").trimEnd()}...`;
}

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
    const params = docObject(c.params);
    // Mã ngắn (đuôi pollId do máy chủ cấp) để nối dòng khóa với dòng tạo
    const ma = String(params?.pollId ?? "").replace(/\D/g, "").slice(-6);
    const tieuDe = `${NHAN} ${hanhDong}${ma ? ` (mã ${ma})` : ""}`;
    // Dòng KHÓA không chép câu hỏi: dòng đứng tên người KHÓA, còn câu hỏi là chữ của người TẠO -
    // chép sang là đưa chữ của người lạ vào lịch sử dưới tên admin (rà soát tái hiện)
    const cauHoi = c.action === "create" ? sach(params?.question) : "";
    return cauHoi ? `${tieuDe}: "${cauHoi}"` : tieuDe;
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
