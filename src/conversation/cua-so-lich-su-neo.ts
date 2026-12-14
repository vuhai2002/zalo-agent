import { db } from "./database.js";
import { getRecentMessages, type StoredMessage } from "./history-store.js";
import { TRAN_TONG_CHUM } from "../zalo/chum-anh-zalo.js";

/**
 * Cửa sổ lịch sử NEO: lượt gửi model mọi tin từ một mốc cố định (`threads.history_anchor_id`) tới nay,
 * thay vì N tin mới nhất. Router cache theo TIỀN TỐ của request (khóa phiên mỗi thread): cửa sổ trượt
 * bỏ một tin đầu mỗi lượt là đổi tiền tố ngay sau system prompt, mọi ảnh trong lịch sử bị tính lại từ
 * đầu (đo: nối thêm thì lượt sau trúng 85% gồm cả ảnh; trượt thì còn 2.688 token).
 *
 * Mốc dời theo BẬC, mỗi lần một cú trượt cache:
 * - SAU lượt (`doiMocSauLuot`, gọi ngay trước bộ tóm tắt): quá 2N tin thì dời về còn N. Bộ tóm tắt lấy
 *   chính mốc làm ranh giới "đã rớt khỏi cửa sổ", nên lượt kế thấy cửa sổ mới VÀ bản tóm tắt mới cùng
 *   lúc - dời trong lượt thì bản tóm tắt (tạo sau lượt) đổi system prompt thêm một lượt nữa.
 * - TRONG lượt (`layLichSuTheoMoc`): chỉ khi tin dồn quá 3N - nhóm nghe thụ động tích cả trăm tin giữa
 *   hai lần được nhắc, hoặc thread cũ lần đầu chạy bản này (mốc 0 = cả lịch sử).
 *
 * Mốc trỏ tin đã bị dọn (prune, xóa ngữ cảnh) vẫn đúng: id tăng dần không tái dùng (AUTOINCREMENT),
 * "mọi tin có id >= mốc" là phần còn lại sau mốc.
 */

const docMocStmt = db.prepare("SELECT history_anchor_id AS moc FROM threads WHERE account_id = ? AND thread_id = ?");
const ghiMocStmt = db.prepare("UPDATE threads SET history_anchor_id = ? WHERE account_id = ? AND thread_id = ?");
const demTuMocStmt = db.prepare("SELECT COUNT(*) AS n FROM messages WHERE account_id = ? AND thread_id = ? AND id >= ?");
const tinThuNStmt = db.prepare("SELECT id FROM messages WHERE account_id = ? AND thread_id = ? ORDER BY id DESC LIMIT 1 OFFSET ?");

export function docMocLichSu(accountId: string, threadId: string): number {
  return (docMocStmt.get(accountId, threadId) as { moc?: number } | undefined)?.moc ?? 0;
}

function demTuMoc(accountId: string, threadId: string, moc: number): number {
  return (demTuMocStmt.get(accountId, threadId, moc) as { n: number }).n;
}

const chumCuaDongStmt = db.prepare("SELECT sender_id AS nguoi, json_extract(chum_anh, '$.id') AS chum FROM messages WHERE id = ?");
const tinTruocMocStmt = db.prepare("SELECT id FROM messages WHERE account_id = ? AND thread_id = ? AND id < ? ORDER BY id DESC LIMIT 1 OFFSET ?");
const dauChumStmt = db.prepare(
  "SELECT MIN(id) AS dau FROM messages WHERE account_id = ? AND thread_id = ? AND id < ? AND id >= ? AND sender_id IS ? AND json_extract(chum_anh, '$.id') = ?",
);

/**
 * Mốc rơi vào GIỮA một chùm ảnh thì lùi về tấm đầu của chính chùm đó. Mỗi tấm chùm là một dòng, nên
 * "giữ N tin" cắt đôi chùm lớn hơn N: gửi chùm 50 ảnh xong, lượt hỏi "ảnh số 5" chỉ còn thấy tấm 32-50.
 * Chỉ xét chùm của CÙNG người gửi và trong `TRAN_TONG_CHUM` dòng ngay trước mốc: mã chùm do client tự
 * khai, khai trùng mã một chùm cũ không được kéo mốc lùi xa (cửa sổ phình, mất cả cache).
 */
function luiVeDauChum(accountId: string, threadId: string, moc: number): number {
  const dong = chumCuaDongStmt.get(moc) as { nguoi: string | null; chum: string | null } | undefined;
  if (!dong?.chum) return moc;
  const bien = (tinTruocMocStmt.get(accountId, threadId, moc, TRAN_TONG_CHUM - 1) as { id: number } | undefined)?.id ?? 0;
  const dau = (dauChumStmt.get(accountId, threadId, moc, bien, dong.nguoi, dong.chum) as { dau: number | null }).dau;
  return dau ?? moc;
}

/** Đặt mốc để còn đúng `giu` tin mới nhất (ít hơn thì mốc 0 = cả lịch sử), không cắt đôi chùm ảnh */
function datMocGiu(accountId: string, threadId: string, giu: number): number {
  const tho = (tinThuNStmt.get(accountId, threadId, Math.max(0, giu - 1)) as { id: number } | undefined)?.id ?? 0;
  const moc = tho > 0 ? luiVeDauChum(accountId, threadId, tho) : 0;
  ghiMocStmt.run(moc, accountId, threadId);
  return moc;
}

/**
 * Lịch sử cho một lượt: mọi tin từ mốc. `soDongDu` = số dòng của chính lượt này + tin đang chờ trong
 * hàng gộp (đã nằm trong lịch sử, sẽ bị lọc bỏ) - không tính vào cỡ cửa sổ.
 */
export function layLichSuTheoMoc(accountId: string, threadId: string, n: number, soDongDu: number): StoredMessage[] {
  let moc = docMocLichSu(accountId, threadId);
  if (demTuMoc(accountId, threadId, moc) - soDongDu > 3 * n) moc = datMocGiu(accountId, threadId, n + soDongDu);
  // Trần đọc chỉ là lưới đỡ: sau bước trên số tin từ mốc không vượt nó (mốc lùi về đầu chùm thêm tối đa
  // `TRAN_TONG_CHUM` dòng), nên không cắt mất đầu cửa sổ
  return getRecentMessages(accountId, threadId, 3 * n + soDongDu + TRAN_TONG_CHUM, moc);
}

/** Gọi SAU lượt trả lời, trước bộ tóm tắt: cửa sổ quá 2N thì dời mốc về còn N. Trả về mốc hiện hành. */
export function doiMocSauLuot(accountId: string, threadId: string, n: number): number {
  const moc = docMocLichSu(accountId, threadId);
  return demTuMoc(accountId, threadId, moc) > 2 * n ? datMocGiu(accountId, threadId, n) : moc;
}
