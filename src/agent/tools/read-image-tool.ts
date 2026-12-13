import { tool } from "ai";
import { z } from "zod";
import { docTinTheoId, getRecentMessages } from "../../conversation/history-store.js";
import { loadStoredImage } from "../../conversation/media-store.js";
import { askAboutImage } from "../vision-sidecar.js";
import type { ToolContext } from "./index.js";
import { ketQuaLoi } from "./tool-failure-result.js";
import { chonMucCuaTinDuocTraLoi, chonTheoTinDuocTraLoi, THE_ANH, tinGocDuocTraLoi } from "./tin-goc-duoc-tra-loi.js";

/**
 * Tool "nhìn kỹ lại" ảnh - mảnh cuối của hệ vision (pattern read_image của
 * GoClaw / vision_analyze của Hermes): mô tả cache sinh TRƯỚC khi biết câu
 * hỏi nên lossy - "đếm số cá màu vàng" cần hỏi lại con mắt với prompt đúng
 * câu hỏi. Agent tự quyết khi nào mô tả sẵn có không đủ.
 *
 * Chỉ vào schema khi sidecar đã cấu hình (tool-registry `available`).
 */

/**
 * Trần số ảnh gần đây agent chọn được qua imageIndex. Chính sách tự đặt: đủ
 * rộng cho "ảnh thứ 3 tính từ dưới lên", đủ hẹp để model không phải đếm mò
 * trong danh sách dài. Không đọc file nào cho tới khi model chọn nên trần này
 * không tốn gì.
 */
const RECENT_IMAGE_LIMIT = 10;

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

/** `ask` tiêm được để test không chạm mạng thật */
export function createReadImageTool(ctx: ToolContext, ask = askAboutImage) {
  return tool({
    description:
      "Nhìn kỹ lại ảnh đã nhận trong hội thoại bằng model đọc ảnh, với một câu hỏi cụ thể " +
      "(đếm số lượng, đọc chữ nhỏ, xác định chi tiết, so sánh màu sắc). " +
      "Dùng khi mô tả ảnh sẵn có trong hội thoại không đủ chi tiết để trả lời người dùng. " +
      "Người dùng bấm Trả lời một ảnh (thẻ [trả lời tin ...]) thì imageIndex=0: máy chủ lấy đúng ảnh đó - đừng tự đếm số.",
    inputSchema: z.object({
      question: z
        .string()
        .min(1)
        .describe('Câu hỏi cụ thể về ảnh, vd "Đếm chính xác số cá màu vàng trong ảnh"'),
      imageIndex: z.coerce
        .number()
        .int()
        .min(0)
        .max(RECENT_IMAGE_LIMIT)
        .optional()
        .describe("0 = ảnh của tin người dùng đang bấm Trả lời (máy chủ tự lấy, kể cả ảnh cũ); 1 = ảnh mới nhất, 2 = ảnh trước đó..."),
    }),
    execute: async ({ question, imageIndex: imageIndexTruyen }) => {
      // Người dùng bấm Trả lời một ảnh cũ: mặc định là ảnh ĐÓ (tra thẳng dòng tin gốc, kể cả ngoài cửa
      // sổ lịch sử), không phải ảnh mới nhất. Ảnh đó đã bị dọn thì báo - không xem ảnh khác thay vào.
      const goc = chonTheoTinDuocTraLoi(imageIndexTruyen) ? tinGocDuocTraLoi(ctx.batch) : undefined;
      const chon = chonMucCuaTinDuocTraLoi(goc, goc ? (docTinTheoId(ctx.account.id, ctx.message.threadId, goc.idTinGoc)?.images ?? []) : [], THE_ANH);
      if (chon.loai === "het-han") {
        return ketQuaLoi("Ảnh của tin người dùng đang trả lời đã bị dọn khỏi bộ nhớ (quá hạn lưu), không xem lại được. Nhờ người dùng gửi lại ảnh - đừng xem ảnh khác thay vào.");
      }
      const paths = chon.loai === "muc" ? [chon.muc] : collectRecentImagePaths(ctx);
      const imageIndex = chon.loai === "muc" ? 1 : imageIndexTruyen || 1;
      if (paths.length === 0) {
        return ketQuaLoi("Không có ảnh nào trong hội thoại gần đây để xem.");
      }
      const relPath = paths[imageIndex - 1];
      if (!relPath) {
        return ketQuaLoi(
          `Hội thoại chỉ còn ${paths.length} ảnh gần đây - imageIndex ${imageIndex} vượt quá.`,
        );
      }
      const image = loadStoredImage(relPath);
      if (!image) {
        return ketQuaLoi("Ảnh này đã bị dọn khỏi bộ nhớ (quá hạn lưu trữ), không xem lại được nữa.");
      }
      try {
        const answer = await ask(image, question);
        return answer || ketQuaLoi("Model đọc ảnh không trả lời được câu hỏi này.");
      } catch (err) {
        // Trả thông báo cho model diễn giải, không throw ra agent loop -
        // cùng luật với web_search (provider lỗi không được giết cả lượt)
        const reason = err instanceof Error ? err.message : String(err);
        return ketQuaLoi(
          `Hệ thống đọc ảnh đang lỗi (${reason}). Nói thật với người dùng là chưa xem kỹ được ảnh, đừng đoán nội dung.`,
        );
      }
    },
  });
}
