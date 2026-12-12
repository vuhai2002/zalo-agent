/**
 * Đọc trường `content.params` của tin Zalo - dùng chung cho tệp, tin thoại,
 * video. `params` là CHUỖI JSON ở đa số tin, object ở một số; hỏng thì rỗng.
 */
export function docParams(raw: unknown): Record<string, unknown> {
  if (typeof raw !== "string") return raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  try {
    const p = JSON.parse(raw);
    return p && typeof p === "object" ? p : {};
  } catch {
    return {};
  }
}

/** Cỡ khai trong `params.fileSize` - chuỗi ở đa số tin, SỐ ở một số tin (đo trên dữ liệu thật) */
export function coKhaiCua(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}
