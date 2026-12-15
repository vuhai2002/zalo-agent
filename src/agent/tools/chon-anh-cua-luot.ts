import { getRecentMessages } from "../../conversation/history-store.js";
import { TRAN_TONG_CHUM, xepChumTheoViTri } from "../../zalo/chum-anh-zalo.js";
import type { ToolContext } from "./index.js";

/**
 * Danh sách ảnh gần đây của hội thoại cho `create_image` (sửa ảnh người dùng gửi). Model chính đọc ảnh
 * thẳng trong lượt nên không còn tool xem/chép ảnh nào dùng tới phần chọn ảnh theo số.
 */

/**
 * Trần số ảnh gần đây agent chọn được qua `anhGoc` của create_image: bằng cỡ chùm tối đa, để tấm 1/12 của một chùm 12 ảnh
 * vẫn chọn được (trần 10 cũ thì không). Không đọc file nào cho tới khi model chọn nên trần này không tốn gì.
 */
export const RECENT_IMAGE_LIMIT = TRAN_TONG_CHUM;

/**
 * Gom đường dẫn ảnh MỚI NHẤT TRƯỚC: batch của lượt hiện tại rồi tới history.
 * Xuất riêng để test không cần dựng tool.
 *
 * Theo ĐÚNG thứ tự model thấy: chùm ảnh sắp theo vị trí (`xepChumTheoViTri`, cùng hàm lúc dựng lượt) chứ
 * không theo thứ tự tới - 57% chùm tới lệch thứ tự, đánh số theo thứ tự tới thì "sửa ảnh cuối" sửa nhầm
 * tấm khác rồi gửi thẳng vào chat.
 *
 * Batch nay CŨNG nằm trong history (tin ghi ngay lúc nhận), nên duyệt batch
 * trước rồi bỏ trùng là cách giữ đúng thứ tự "mới nhất trước" mà không đếm hai
 * lần cùng một tấm.
 */
export function collectRecentImagePaths(ctx: ToolContext): string[] {
  const paths: string[] = [];
  const batch = xepChumTheoViTri(ctx.batch);
  for (let i = batch.length - 1; i >= 0; i--) {
    for (const image of batch[i]!.images) {
      if (image.localPath) paths.push(image.localPath);
    }
  }
  const history = xepChumTheoViTri(getRecentMessages(ctx.account.id, ctx.message.threadId, RECENT_IMAGE_LIMIT + 20));
  for (let i = history.length - 1; i >= 0; i--) {
    // Ảnh bot tự vẽ nằm trên dòng của bot nhưng model KHÔNG thấy pixel của nó trong lịch sử - đếm vào
    // là lệch số thứ tự của mọi ảnh người dùng gửi. Lấy riêng qua `anhBotVuaVe`.
    if (history[i]!.role !== "user") continue;
    paths.push(...(history[i]!.images ?? []));
  }
  // BỎ TRÙNG: từ khi tin người dùng được ghi ngay lúc nhận, ảnh của batch đang
  // chạy nằm ở CẢ hai nguồn trên. Không lọc thì "ảnh thứ 2" lại chính là ảnh
  // thứ nhất, và mọi ảnh cũ bị đẩy lùi một bậc - model chọn số nào cũng trượt.
  return [...new Set(paths)].slice(0, RECENT_IMAGE_LIMIT);
}

/** Ảnh bot vẽ gần nhất trong cuộc trò chuyện (cho "chỉnh lại ảnh vừa vẽ"), hoặc null nếu không còn */
export function anhBotVuaVe(ctx: ToolContext): string | null {
  const history = getRecentMessages(ctx.account.id, ctx.message.threadId, RECENT_IMAGE_LIMIT + 20);
  for (let i = history.length - 1; i >= 0; i--) {
    const m = history[i]!;
    if (m.role === "assistant" && m.images?.length) return m.images[m.images.length - 1]!;
  }
  return null;
}
