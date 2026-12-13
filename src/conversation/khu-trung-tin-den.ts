import { db } from "./database.js";
import type { DongTinGoc } from "../zalo/zalo-reply-quote-in.js";

const daCoTinDenStmt = db.prepare(
  `SELECT 1 FROM messages
   WHERE account_id = ? AND thread_id = ? AND (
     (msg_id = ? AND ? <> '')
     OR (msg_id IS NULL AND role = 'user' AND sender_id = ? AND created_at = ?)
   )
   LIMIT 1`,
);

/**
 * Tin đến này đã nằm trong lịch sử chưa.
 *
 * Vì sao cần: tin lỡ được Zalo gửi lại qua hàng chờ lấy bù (cmd 510/511) có
 * thể trùng tin đã tới trực tiếp; zca-js 2.3.0 còn nhận cả cmd 551 cạnh 501.
 *
 * Hai vế:
 * - cùng mã tin Zalo (mã rỗng thì vế này không khớp);
 * - dòng KHÔNG có mã (`msg_id IS NULL`: ghi trước khi có cột, hoặc tin tới với
 *   mã rỗng - `appendMessage` lưu "" thành NULL): khớp theo người gửi + giờ
 *   gửi. `created_at` của tin đến lưu đúng `sentAt` tới từng ms. Vế này cần
 *   cho lần lấy bù đầu tiên sau deploy, khi mọi dòng cũ đều chưa có mã.
 *   `msg_id IS NULL` là chốt quan trọng: thiếu nó thì hai tin KHÁC NHAU cùng
 *   người cùng ms (giờ gửi bị kẹp về giờ nhận, tin trong một trang lấy bù) bị
 *   coi là trùng và tin thật bị bỏ câm.
 */
export function daCoTinDen(
  accountId: string,
  threadId: string,
  tin: { msgId: string; senderId: string; sentAt: string },
): boolean {
  return daCoTinDenStmt.get(accountId, threadId, tin.msgId, tin.msgId, tin.senderId, tin.sentAt) !== undefined;
}

const tinGocStmt = db.prepare(
  `SELECT id, role, sender_id, sender_name, content, created_at FROM messages
   WHERE account_id = ? AND thread_id = ? AND msg_id = ?
   ORDER BY id DESC LIMIT 1`,
);

/**
 * Tin gốc của một tin trả lời, nếu còn trong lịch sử thread (khớp mã tin Zalo `globalMsgId`).
 * Chỉ tin ĐẾN có `msg_id` - tin bot gửi không lưu mã, nên trích dẫn tin bot dùng chữ Zalo gửi kèm.
 */
export function timTinGocTheoMsgId(
  accountId: string,
  threadId: string,
  msgId: string,
): DongTinGoc | undefined {
  if (!msgId) return undefined;
  const r = tinGocStmt.get(accountId, threadId, msgId) as
    | { id: number; role: "user" | "assistant"; sender_id: string | null; sender_name: string | null; content: string; created_at: string }
    | undefined;
  if (!r) return undefined;
  return {
    id: r.id,
    role: r.role,
    ...(r.sender_id ? { senderId: r.sender_id } : {}),
    ...(r.sender_name ? { senderName: r.sender_name } : {}),
    content: r.content,
    createdAt: r.created_at,
  };
}
