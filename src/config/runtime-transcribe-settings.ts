import { db } from "../conversation/database.js";
import { env } from "./env.js";
import { laGoiThangHang } from "./llm-provider-kind.js";
import { getEffectiveLlmSettings } from "./runtime-llm-settings.js";
import { decryptSecret, encryptSecret, maskSecret } from "./secret-cipher.js";
import { giaiCauHinhChepLoi, type LlmChoChepLoi, type TranscribeSettings } from "./giai-cau-hinh-chep-loi.js";

export type { CauHinhGoiChepLoi, LlmChoChepLoi, TranscribeSettings } from "./giai-cau-hinh-chep-loi.js";
export { giaiCauHinhChepLoi } from "./giai-cau-hinh-chep-loi.js";

/**
 * Cấu hình chép lời (tool `nghe_noi_dung` + tự nghe tin thoại), sửa từ modal Settings của
 * dòng tool trên trang Tools. Lưu bảng runtime_settings dùng chung, key mã hóa AES-256-GCM
 * (cùng luật với runtime-image-settings).
 *
 * MẶC ĐỊNH dùng chung base URL + API key của LLM chính: đổi khóa router chỉ phải sửa MỘT
 * chỗ (trang LLM). Tắt dùng chung thì nhập riêng - cho ca khóa chat bị giới hạn model trên
 * router mà bảng chọn model của khóa không liệt kê được model chép lời (9Router chỉ hiện model
 * chat ở đó), nên phải dùng một khóa khác cho riêng việc chép lời.
 *
 * Model KHÔNG nhận tên combo: endpoint chép lời của 9Router chỉ hiểu `provider/model` (combo
 * trả 400 "Invalid model format"), và quyền của khóa xét đúng model thật - combo trong danh
 * sách cho phép không cấp quyền cho model bên trong nó ở đường này (đo trên router 0.5.131).
 */

const DUNG_CHUNG_KEY = "transcribe_dung_chung_llm";
const BASE_URL_KEY = "transcribe_base_url";
const MODEL_KEY = "transcribe_model";
const API_KEY_KEY = "transcribe_api_key";

const getStmt = db.prepare("SELECT value FROM runtime_settings WHERE key = ?");
const setStmt = db.prepare(`
  INSERT INTO runtime_settings (key, value, updated_at)
  VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
`);
const delStmt = db.prepare("DELETE FROM runtime_settings WHERE key = ?");

function read(key: string): string | undefined {
  return (getStmt.get(key) as { value: string } | undefined)?.value;
}

function readApiKey(): string {
  const stored = read(API_KEY_KEY);
  if (!stored) return "";
  try {
    return decryptSecret(stored);
  } catch {
    // Key hỏng (đổi CREDENTIALS_ENCRYPTION_KEY) - coi như chưa có, nút thử sẽ nói ra
    return "";
  }
}

export function getTranscribeSettings(): TranscribeSettings {
  return {
    dungChungLlm: read(DUNG_CHUNG_KEY) !== "0",
    baseUrl: read(BASE_URL_KEY) ?? "",
    model: read(MODEL_KEY) ?? env.TRANSCRIBE_MODEL,
    apiKey: readApiKey(),
  };
}

export function llmChoChepLoi(): LlmChoChepLoi {
  const s = getEffectiveLlmSettings();
  return { goiThangHang: laGoiThangHang(s.provider), baseUrl: s.baseUrl ?? "", apiKey: s.apiKey ?? "" };
}

export type TranscribeSettingsUpdate = {
  dungChungLlm?: boolean;
  /** Chuỗi rỗng tường minh = xóa */
  baseUrl?: string;
  /** Chuỗi rỗng tường minh = xóa (quay về env `TRANSCRIBE_MODEL`) */
  model?: string;
  /** Bỏ trống = giữ key hiện tại; chuỗi rỗng tường minh = xóa key */
  apiKey?: string;
};

export function updateTranscribeSettings(update: TranscribeSettingsUpdate): TranscribeSettings {
  const apply = (key: string, value: string | undefined, encrypt = false): void => {
    if (value === undefined) return;
    if (value === "") delStmt.run(key);
    else setStmt.run(key, encrypt ? encryptSecret(value) : value);
  };
  if (update.dungChungLlm !== undefined) setStmt.run(DUNG_CHUNG_KEY, update.dungChungLlm ? "1" : "0");
  apply(BASE_URL_KEY, update.baseUrl?.trim());
  apply(MODEL_KEY, update.model?.trim());
  apply(API_KEY_KEY, update.apiKey, true);
  return getTranscribeSettings();
}

/** Xóa sạch cấu hình riêng (kể cả key) - quay về dùng chung LLM + model mặc định */
export function clearTranscribeSettings(): TranscribeSettings {
  for (const key of [DUNG_CHUNG_KEY, BASE_URL_KEY, MODEL_KEY, API_KEY_KEY]) delStmt.run(key);
  return getTranscribeSettings();
}

/** Dạng an toàn trả về dashboard - không bao giờ lộ key đầy đủ */
export function getTranscribeSettingsForApi() {
  const s = getTranscribeSettings();
  const llm = llmChoChepLoi();
  return {
    dungChungLlm: s.dungChungLlm,
    baseUrl: s.baseUrl,
    model: s.model,
    apiKeyMasked: maskSecret(s.apiKey),
    // apiKeyMasked KHÔNG BAO GIỜ rỗng (trống ra "chưa cấu hình") nên phải có cờ riêng
    hasApiKey: Boolean(s.apiKey),
    configured: giaiCauHinhChepLoi(s, llm) !== null,
    // Hiện trong modal khi dùng chung: biết lời gọi đang đi đâu mà không phải mở trang LLM
    llm: { baseUrl: llm.baseUrl, dungDuoc: !llm.goiThangHang && Boolean(llm.baseUrl && llm.apiKey) },
  };
}
