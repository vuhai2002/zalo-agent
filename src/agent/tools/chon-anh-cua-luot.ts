import { getRecentMessages } from "../../conversation/history-store.js";
import type { ToolContext } from "./index.js";

/**
 * Danh sách ảnh gần đây của hội thoại cho `create_image` (sửa ảnh người dùng gửi). Model chính đọc ảnh
 * thẳng trong lượt nên không còn tool xem/chép ảnh nào dùng tới phần chọn ảnh theo số.
 */

/**
 * Trần số ảnh gần đây agent chọn được qua imageIndex. Chính sách tự đặt: đủ
 * rộng cho "ảnh thứ 3 tính từ dưới lên", đủ hẹp để model không phải đếm mò
 * trong danh sách dài. Không đọc file nào cho tới khi model chọn nên trần này
 * không tốn gì.
 */
export const RECENT_IMAGE_LIMIT = 10;

/**
 * Gom đường dẫn ảnh MỚI NHẤT TRƯỚC: batch của lượt hiện tại rồi tới history.
 * Xuất riêng để test không cần dựng tool.
 *
 * Batch nay CŨNG nằm trong history (tin ghi ngay lúc nhận), nên duyệt batch
 * trước rồi bỏ trùng là cách giữ đúng thứ tự "mới nhất trước" mà không đếm hai
 * lần cùng một tấm.
 */
export function collectRecentImagePaths(ctx: ToolContext): string[] {
  const paths: string[] = [];
  for (let i = ctx.batch.length - 1; i >= 0; i--) {
    for (const image of ctx.batch[i]!.images) {
      if (image.localPath) paths.push(image.localPath);
    }
  }
  const history = getRecentMessages(ctx.account.id, ctx.message.threadId);
  for (let i = history.length - 1; i >= 0; i--) {
    paths.push(...(history[i]!.images ?? []));
  }
  // BỎ TRÙNG: từ khi tin người dùng được ghi ngay lúc nhận, ảnh của batch đang
  // chạy nằm ở CẢ hai nguồn trên. Không lọc thì "ảnh thứ 2" lại chính là ảnh
  // thứ nhất, và mọi ảnh cũ bị đẩy lùi một bậc - model chọn số nào cũng trượt.
  return [...new Set(paths)].slice(0, RECENT_IMAGE_LIMIT);
}
