import { tool } from "ai";
import { z } from "zod";
import { isImageGenConfigured } from "../../config/runtime-image-settings.js";
import { luuAnhBotVe } from "../../conversation/luu-anh-bot-ve.js";
import { generateImage } from "../../images/image-generation-client.js";
import { checkImageRateLimit } from "../../images/image-rate-limit.js";
import { enqueueSend } from "../../middleware/rate-limiter.js";
import { createLogger } from "../../shared/logger.js";
import { withNamedTempFile } from "../../shared/temp-file-store.js";
import { CREATE_IMAGE_DESCRIPTION } from "./create-image-tool-description.js";
import { veVoiMotLanThuLai } from "./draw-image-with-one-retry.js";
import { chonAnhGuiKem } from "./chon-anh-gui-kem-de-ve.js";
import { ketQuaLoi } from "./tool-failure-result.js";
import { guiFileKemCaption } from "./send-attachment-with-caption.js";
import { ghiChuDaGuiAnh, ghiChuDaGuiChu } from "./sent-by-tool-note.js";
import type { ToolContext } from "./index.js";
import { apiCaNhan } from "./tool-catalog-types.js";

/**
 * Tool vẽ ảnh mới hoặc SỬA ảnh người dùng vừa gửi, rồi gửi luôn vào hội thoại.
 *
 * Nhắn báo trước khi vẽ: đo thật là ~70 giây mỗi ảnh. Im lặng ngần ấy thời gian
 * thì người nhắn tưởng bot lơ và nhắn lại - vừa khó chịu vừa đẻ thêm một lượt.
 * Câu báo chỉ gửi SAU khi đã qua cửa kiểm trần và cấu hình, để không hứa lèo.
 *
 * Gửi ảnh với ĐÚNG đuôi file provider trả về: zca-js định tuyến theo đuôi, chỉ
 * jpg/jpeg/png/webp mới đi đường photo_original và hiện thành ẢNH trong chat -
 * sai đuôi thì nó thành file đính kèm phải bấm tải mới xem được.
 *
 * `generate` tiêm được để test không chạm mạng và không tốn tiền.
 */

const log = createLogger("create-image");

const DELIVERED_NOTE =
  "Đã vẽ và GỬI ảnh cho người dùng rồi. KHÔNG gọi send_file để gửi lại ảnh này.";

/**
 * Câu báo khi lần vẽ đầu hụt và đang gọi lại provider.
 *
 * Nói THẲNG là lần đầu chưa ra chứ không ậm ừ "vẫn đang xử lý": người dùng đã
 * đợi hơn hai phút, giấu đi thì lần chờ thứ hai không có lý do nào giải thích.
 * Nhắc lại mốc thời gian vì lời hứa "1-3 phút" ở đầu lượt đã hết hạn.
 */
const TIN_THU_LAI = "Lần vẽ đầu chưa ra ảnh, mình vẽ lại lần nữa, đợi thêm 1-3 phút nhé...";

/**
 * Trần ký tự prompt. Đây là CHÍNH SÁCH tự đặt, KHÔNG phải giới hạn của provider
 * (chưa đo được giới hạn thật). Mốc tham chiếu: prompt 700 ký tự chép nguyên
 * văn một bài viết cho ra e-magazine đúng ý, nên 4000 là rộng gấp mấy lần nhu
 * cầu thường gặp mà vẫn chặn được model đổ nguyên một tài liệu dài vào.
 * Vượt trần thì schema báo lỗi cho model tự rút gọn, không cắt ngầm.
 */
const MAX_PROMPT_CHARS = 4000;

/**
 * Trần số ảnh gửi kèm một lần vẽ. Ca thật nhiều nhất: thư mời cũ làm mẫu + 3 ảnh cần ghép vào = 4.
 * Ảnh trong kho đã chuẩn hóa về cạnh dài 1536 px nên mỗi tấm chỉ vài trăm KB.
 */
const MAX_ANH_GUI_KEM = 5;

export function createImageTool(ctx: ToolContext, generate = generateImage) {
  const api = apiCaNhan(ctx);
  return tool({
    description: CREATE_IMAGE_DESCRIPTION,
    inputSchema: z.object({
      mode: z
        .enum(["ve_moi", "dung_anh_co_san"])
        .describe(
          'BẮT BUỘC chọn. "ve_moi" = vẽ ảnh hoàn toàn mới chỉ từ mô tả (poster, banner, e-magazine, minh họa). ' +
            '"dung_anh_co_san" = CHỈ khi phải gửi kèm ảnh có sẵn trong hội thoại cho model vẽ: sửa ảnh người dùng ' +
            "gửi, ghép nhiều ảnh, làm theo ảnh mẫu, hoặc chỉnh lại ảnh bạn vừa vẽ",
        ),
      prompt: z
        .string()
        .min(1)
        .max(MAX_PROMPT_CHARS)
        .describe(
          "Mô tả ảnh cần vẽ hoặc thay đổi cần làm. Có gửi kèm ảnh thì gọi chúng là ảnh 1, ảnh 2... theo ĐÚNG thứ tự " +
            "gửi kèm và nói rõ vai trò từng ảnh (ảnh nào là nền/mẫu, lấy gì từ ảnh nào)",
        ),
      anhGoc: z
        .array(z.coerce.number().int().min(1))
        .max(MAX_ANH_GUI_KEM)
        .optional()
        .describe(
          'Chỉ dùng khi mode = "dung_anh_co_san": các ảnh người dùng đã gửi cần kèm theo, đánh số từ ảnh MỚI NHẤT ' +
            "(1 = mới nhất, 2 = ngay trước đó...). Thứ tự trong mảng là thứ tự ảnh 1, ảnh 2... trong prompt. " +
            "Bỏ trống = chỉ ảnh mới nhất",
        ),
      kemAnhVuaVe: z
        .boolean()
        .optional()
        .describe(
          'Chỉ dùng khi mode = "dung_anh_co_san": true = kèm ảnh bạn vẽ gần nhất làm ảnh 1 (đứng trước các ảnh ' +
            "trong anhGoc) - khi người dùng nhờ chỉnh lại ảnh bạn đã vẽ",
        ),
      transparentBackground: z
        .boolean()
        .optional()
        .describe("Cần nền trong suốt (logo, sticker, icon để ghép lên nền khác)"),
      caption: z.string().optional().describe("Lời nhắn gửi kèm ảnh"),
    }),
    execute: async ({ mode, prompt, anhGoc, kemAnhVuaVe, transparentBackground, caption }) => {
      const threadKey = `${ctx.account.id}:${ctx.message.threadId}`;

      if (!isImageGenConfigured()) {
        return ketQuaLoi(
          "Tool vẽ ảnh chưa cấu hình (thiếu base URL, model hoặc API key). Nói thật với người dùng là chưa vẽ được.",
        );
      }

      // Nạp ảnh gốc TRƯỚC khi tính vào trần: xin sửa ảnh không tồn tại thì
      // không có gì được vẽ, không có lý do gì trừ suất của người dùng
      // CHỈ `mode` được quyền quyết định, không phải sự có mặt của anhGoc. Model có thói quen điền đủ
      // mọi tham số (bắt được trên Zalo thật: args {imageIndex: 1} cho một yêu cầu vẽ e-magazine MỚI).
      // Để anhGoc tự quyết thì nó sẽ gửi kèm tấm ảnh cũ trong hội thoại và người dùng nhận về ảnh lạ.
      let refImages: { base64: string; mediaType: string }[] = [];
      if (mode === "dung_anh_co_san") {
        const chon = chonAnhGuiKem(ctx, { anhGoc, kemAnhVuaVe });
        if (!chon.ok) return ketQuaLoi(chon.loi);
        refImages = chon.anh;
      }
      const coAnhKem = refImages.length > 0;

      const rate = checkImageRateLimit(threadKey);
      if (!rate.ok) return ketQuaLoi(rate.reason);

      // Chỉ báo sau khi chắc chắn sẽ vẽ thật
      await enqueueSend(threadKey, () =>
        api.sendMessage(
          {
            // "1-3 phút" chứ không phải "1 phút": đo thật 60 giây cho ảnh
            // thường, 135 giây cho trang nhiều chữ. Hứa 1 phút là hứa hụt.
            msg: coAnhKem
              ? "Đang sửa ảnh, đợi 1-3 phút nhé..."
              : "Đang vẽ ảnh, đợi 1-3 phút nhé...",
          },
          ctx.message.threadId,
          ctx.message.threadType,
        ),
      )
        .then(() => {
          // Câu báo trước cũng là tin THẬT người ta đọc được - vào history như
          // mọi tin khác, không thì dashboard hiện ảnh mà thiếu câu dẫn.
          ctx.ghiNhanDaGui?.(ghiChuDaGuiChu(coAnhKem ? "Đang sửa ảnh, đợi 1-3 phút nhé..." : "Đang vẽ ảnh, đợi 1-3 phút nhé..."));
        })
        .catch(() => {
          // Báo trước hỏng không được làm chết cả lượt vẽ
        });

      try {
        const image = await veVoiMotLanThuLai(
          (p) => generate(p),
          { prompt, refImages, transparentBackground },
          async () => {
            // KHÔNG trừ thêm suất: `checkImageRateLimit` đã chạy ở trên và lần
            // hụt vừa rồi đã tiêu mất một suất rồi. Bắt trả giá hai suất cho
            // một tấm ảnh là phạt người dùng vì lỗi của provider.
            await enqueueSend(threadKey, () =>
              api.sendMessage({ msg: TIN_THU_LAI }, ctx.message.threadId, ctx.message.threadType),
            );
            ctx.ghiNhanDaGui?.(ghiChuDaGuiChu(TIN_THU_LAI));
          },
        );
        const fileName = `anh-${Date.now()}.${image.ext}`;
        await withNamedTempFile(fileName, image.data, (filePath) =>
          guiFileKemCaption(
            api,
            threadKey,
            ctx.message.threadId,
            ctx.message.threadType,
            filePath,
            caption,
          ),
        );
        // Lưu tấm vừa vẽ vào kho ảnh của cuộc chat: lượt sau "chỉnh lại" gửi được đúng tấm này
        const daLuu = luuAnhBotVe(ctx.account.id, ctx.message.threadId, image.data, image.ext);
        ctx.ghiNhanDaGui?.(ghiChuDaGuiAnh(1, caption), daLuu ? [daLuu] : undefined);
        log.info(
          { accountId: ctx.account.id, threadId: ctx.message.threadId, kb: Math.round(image.data.length / 1024), anhKem: refImages.length },
          "Đã gửi ảnh tự vẽ",
        );
        return `${DELIVERED_NOTE} (${Math.round(image.data.length / 1024)} KB)`;
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        log.warn({ err }, "Vẽ ảnh thất bại");
        return ketQuaLoi(`Vẽ ảnh thất bại (${reason}). Nói thật với người dùng, đừng hứa gửi ảnh sau.`);
      }
    },
  });
}
