import { Hono } from "hono";
import { z } from "zod";
import {
  clearTranscribeSettings,
  getTranscribeSettings,
  getTranscribeSettingsForApi,
  llmChoChepLoi,
  updateTranscribeSettings,
} from "../../config/runtime-transcribe-settings.js";
import { thuVoiGiaTriDangNhap } from "../../nghe/thu-chep-loi.js";
import { createLogger } from "../../shared/logger.js";

const log = createLogger("transcribe-routes");

const giaTriSchema = z.object({
  dungChungLlm: z.boolean().optional(),
  // Chuỗi rỗng tường minh = xóa
  baseUrl: z.union([z.string().trim().startsWith("http"), z.literal("")]).optional(),
  model: z.string().max(200).optional(),
  // Bỏ trống (undefined) = giữ key; chuỗi rỗng = xóa key
  apiKey: z.string().max(500).optional(),
});

/** /api/transcribe - cấu hình chép lời (tool nghe_noi_dung + tin thoại). Key KHÔNG BAO GIỜ trả về plaintext. */
export const transcribeRoutes = new Hono()

  .get("/", (c) => c.json(getTranscribeSettingsForApi()))

  .patch("/", async (c) => {
    const parsed = giaTriSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: "Dữ liệu không hợp lệ", issues: parsed.error.issues }, 400);
    }
    updateTranscribeSettings(parsed.data);
    // Audit: ghi field nào đổi, không ghi giá trị (tránh lộ key vào log)
    log.info(
      { changedFields: Object.keys(parsed.data).filter((k) => parsed.data[k as never] !== undefined) },
      "Đổi cấu hình chép lời từ dashboard",
    );
    return c.json({ ok: true, ...getTranscribeSettingsForApi() });
  })

  // Xóa sạch KỂ CẢ key: đường PATCH quy ước "key trống = giữ key cũ" nên không gỡ được key
  // qua PATCH, phải có hành động riêng
  .delete("/", (c) => {
    clearTranscribeSettings();
    log.info("Xóa cấu hình chép lời từ dashboard");
    return c.json({ ok: true, ...getTranscribeSettingsForApi() });
  })

  // Gửi 0,5 giây im lặng bằng giá trị ĐANG NHẬP (chưa lưu) - lộ ngay lỗi quyền khóa / tên
  // combo / sai base URL mà không phải chờ người dùng thật gặp
  .post("/test", async (c) => {
    const parsed = giaTriSchema.safeParse((await c.req.json().catch(() => ({}))) ?? {});
    if (!parsed.success) {
      return c.json({ error: "Dữ liệu không hợp lệ" }, 400);
    }
    // 200 cả khi thử hỏng: lời gọi tới dashboard thành công, kết quả nằm ở `ok` - client
    // `request()` ném với mã khác 2xx và làm rơi mất `loi` + `goiY`
    return c.json(await thuVoiGiaTriDangNhap(getTranscribeSettings(), parsed.data, llmChoChepLoi(), fetch));
  });
