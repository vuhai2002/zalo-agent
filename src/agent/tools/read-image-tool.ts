import { tool } from "ai";
import { z } from "zod";
import { askAboutImage } from "../vision-sidecar.js";
import type { ToolContext } from "./index.js";
import { ketQuaLoi } from "./tool-failure-result.js";
import { chonAnhCuaLuot, RECENT_IMAGE_LIMIT } from "./chon-anh-cua-luot.js";

/** Giữ chỗ import cũ: `create_image` và test lấy hàm gom ảnh từ đây */
export { collectRecentImagePaths } from "./chon-anh-cua-luot.js";

/**
 * Tool "nhìn kỹ lại" ảnh - mảnh cuối của hệ vision (pattern read_image của
 * GoClaw / vision_analyze của Hermes): mô tả cache sinh TRƯỚC khi biết câu
 * hỏi nên lossy - "đếm số cá màu vàng" cần hỏi lại con mắt với prompt đúng
 * câu hỏi. Agent tự quyết khi nào mô tả sẵn có không đủ.
 *
 * Chỉ vào schema khi sidecar đã cấu hình (tool-registry `available`).
 */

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
      const chon = chonAnhCuaLuot(ctx, imageIndexTruyen);
      if (!chon.ok) return ketQuaLoi(chon.loi);
      const image = chon.image;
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
