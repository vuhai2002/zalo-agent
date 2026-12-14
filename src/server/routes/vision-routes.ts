import { Hono } from "hono";
import { z } from "zod";
import { getVisionSettingsForApi, updateVisionSettings } from "../../config/runtime-vision-settings.js";
import { createLogger } from "../../shared/logger.js";

const log = createLogger("vision-routes");

const updateSchema = z.object({ mode: z.enum(["auto", "on", "off"]).optional() });

/** Trạng thái phát hiện vision của model chính (cấu hình chung, không tính override agent) */
async function detectionState() {
  const { resolveImageContextMode } = await import("../../agent/agent-turn-content.js");
  const imageMode = await resolveImageContextMode();
  return { imageMode };
}

/** /api/vision - chế độ đọc ảnh của model chính (Tự dò / Bật / Tắt) + chế độ đang hiệu lực */
export const visionRoutes = new Hono()

  .get("/", async (c) => {
    return c.json({ ...getVisionSettingsForApi(), ...(await detectionState()) });
  })

  .patch("/", async (c) => {
    const parsed = updateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: "Dữ liệu không hợp lệ", issues: parsed.error.issues }, 400);
    }

    updateVisionSettings(parsed.data);
    // Đổi cấu hình phải thấy hiệu lực ngay, không đợi cache /models hết hạn
    const { clearVisionDetectionCache } = await import("../../agent/model-vision-detection.js");
    clearVisionDetectionCache();

    // Audit: ghi field nào đổi, không ghi giá trị (tránh lộ key vào log)
    log.info(
      { changedFields: Object.keys(parsed.data).filter((k) => parsed.data[k as never] !== undefined) },
      "Đổi cấu hình vision từ dashboard",
    );
    return c.json({ ok: true, ...getVisionSettingsForApi(), ...(await detectionState()) });
  });
