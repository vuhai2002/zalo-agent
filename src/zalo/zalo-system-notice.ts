/**
 * Nhận ra THÔNG BÁO HỆ THỐNG của Zalo đi chung đường với tin nhắn: "X đã ghim tin
 * nhắn", "Bạn vừa kết bạn với X", nhật ký cuộc gọi, bình chọn, thẻ nhắc hẹn của
 * nhóm... Không ai GÕ ra những tin này, nên bot không được trả lời vào chúng.
 *
 * Vì sao cần: parser coi mọi `content` dạng object có `title` là chữ người gửi gõ,
 * nên prod có 9 lượt bot trả lời vào "... đã ghim tin nhắn" / "Bạn vừa kết bạn với
 * ..." (đo 2026-12-12). Danh sách loại tin lấy từ kho lưu trữ tin thật
 * (`zalo-archive-mcp`, `NOT_CONVERSATION` + `msginfo.actionlist` + tin cuộc gọi),
 * đối chiếu số đếm thật:
 *
 * - `webchat` + `content.action = "msginfo.actionlist"` (396): ghim / bỏ ghim, xin vào
 *   nhóm, xác nhận tham gia lịch hẹn, một phần "kết bạn".
 * - `chat.ecard` (263): thẻ Zalo gửi - kết bạn, sinh nhật, nhắc hẹn của nhóm tới giờ.
 * - `group.poll` (242): tạo / bỏ phiếu / khóa bình chọn.
 * - `chat.list.action` (1319): thẻ thông báo ("Đăng nhập Zalo trên máy tính...").
 * - `chat.webcontent`, `chat.webcontent.v2` (954): thẻ nội dung động (thẻ ngân hàng...).
 * - `chat.recommended` + action cuộc gọi (27603): cuộc gọi đi / đến / nhỡ / gọi nhóm.
 *
 * KHÔNG nằm ở đây: danh thiếp (`recommened.user`, xem `zalo-contact-card.ts`) và link
 * (`recommened.link`) - đó là thứ người dùng chủ động gửi.
 *
 * Module THUẦN.
 */

const LOAI_THONG_BAO = new Set(["chat.ecard", "group.poll", "chat.list.action", "chat.webcontent", "chat.webcontent.v2"]);

const ACTION_CUOC_GOI = new Set(["recommened.misscall", "recommened.calltime", "recommened.groupcall"]);

const ACTION_MSGINFO = "msginfo.actionlist";

function actionCua(content: unknown): string {
  if (!content || typeof content !== "object" || Array.isArray(content)) return "";
  const a = (content as Record<string, unknown>).action;
  return typeof a === "string" ? a : "";
}

export function laThongBaoHeThong(msgType: string, content: unknown): boolean {
  if (LOAI_THONG_BAO.has(msgType)) return true;
  const action = actionCua(content);
  if (msgType === "webchat" && action === ACTION_MSGINFO) return true;
  return msgType === "chat.recommended" && ACTION_CUOC_GOI.has(action);
}
