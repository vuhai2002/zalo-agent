/**
 * Định dạng số cho thẻ đính kèm, như Zalo: thời lượng "00:33" / "1:02:05", cỡ tệp "1,2 MB".
 *
 * Module THUẦN.
 */
export function thoiLuong(ms: number | null | undefined): string | null {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return null;
  const tong = Math.round(ms / 1000);
  const h = Math.floor(tong / 3600);
  const m = Math.floor((tong % 3600) / 60);
  const s = tong % 60;
  const hai = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${hai(m)}:${hai(s)}` : `${hai(m)}:${hai(s)}`;
}

export function coTep(byte: number | null | undefined): string | null {
  if (byte === null || byte === undefined || !Number.isFinite(byte) || byte < 0) return null;
  if (byte < 1024) return `${byte} B`;
  const donVi = ["KB", "MB", "GB"];
  let n = byte / 1024;
  let i = 0;
  while (n >= 1024 && i < donVi.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toLocaleString("vi-VN", { maximumFractionDigits: n < 10 ? 1 : 0 })} ${donVi[i]}`;
}

/** Màu biểu tượng tệp theo đuôi, như Zalo: PDF đỏ, Word xanh dương, Excel xanh lá, nén tím, còn lại xám */
export function mauTep(duoi: string): string {
  const d = duoi.toLowerCase();
  if (d === "pdf") return "#e5383b";
  if (["doc", "docx", "rtf", "odt"].includes(d)) return "#2b6cd8";
  if (["xls", "xlsx", "csv", "ods"].includes(d)) return "#1f9d55";
  if (["ppt", "pptx", "odp"].includes(d)) return "#e8710a";
  if (["zip", "rar", "7z", "tar", "gz"].includes(d)) return "#8b5cf6";
  if (["mp3", "m4a", "aac", "wav", "ogg", "mp4", "mov", "mkv", "webm", "3gp"].includes(d)) return "#0891b2";
  return "#7589a3";
}
