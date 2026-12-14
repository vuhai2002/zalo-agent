import { db } from "../conversation/database.js";
import { env } from "./env.js";

/**
 * Chế độ đọc ảnh của MODEL CHÍNH, sửa được từ trang Providers trên dashboard, lưu bảng
 * runtime_settings dùng chung. Ưu tiên DB -> env (cùng luật với runtime-llm-settings).
 *
 * - auto: tự hỏi router model có đọc được ảnh không (`model-vision-detection.ts`)
 * - on / off: ép. Off = model mù: bỏ ảnh, dặn bot nói thật là không xem được.
 *
 * Không còn model phụ mô tả ảnh: model chính đọc pixel thẳng trong lượt (nhanh hơn và không bị bản
 * mô tả đọc sai tên riêng dắt chép theo - xem `plans/261214-0020-gop-doc-anh-vao-model-chinh/`).
 */

export type VisionMode = "auto" | "on" | "off";

export type VisionSettings = { mode: VisionMode };

const MODE_KEY = "vision_mode";

const getStmt = db.prepare("SELECT value FROM runtime_settings WHERE key = ?");
const setStmt = db.prepare(`
  INSERT INTO runtime_settings (key, value, updated_at)
  VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
`);

export function getVisionSettings(): VisionSettings {
  const stored = (getStmt.get(MODE_KEY) as { value: string } | undefined)?.value;
  const mode: VisionMode = stored === "auto" || stored === "on" || stored === "off" ? stored : env.LLM_VISION_MODE;
  return { mode };
}

export function updateVisionSettings(update: { mode?: VisionMode }): VisionSettings {
  if (update.mode !== undefined) setStmt.run(MODE_KEY, update.mode);
  return getVisionSettings();
}

/** Dạng trả về dashboard */
export function getVisionSettingsForApi(): VisionSettings {
  return getVisionSettings();
}
