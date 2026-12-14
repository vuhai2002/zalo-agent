/**
 * Tên miền CDN của Zalo (ảnh, tệp, video). Một chỗ dùng chung cho hai việc:
 * - bộ tải tệp (`attachments/tai-tep-zalo.ts`): chỉ tải từ các host này, kiểm ở mọi hop;
 * - dữ liệu hiển thị lưu cho dashboard (`hien-thi-tin-den.ts`): chỉ giữ link ảnh trỏ về đây.
 *
 * Danh sách đếm từ kho lưu trữ tin Zalo thật (`*.dlfl.vn`, `*.zdn.vn`, `dlfl.me`, `cscvdl.com`,
 * `cscfdl.com`) cộng `flchat.vn`/`dlmd.me`/`zadn.vn` theo OpenClaw và kho lưu trữ.
 *
 * Module THUẦN.
 */
export const HOST_TEP_ZALO = [
  "zdn.vn",
  "zadn.vn",
  "dlfl.vn",
  "dlfl.me",
  "flchat.vn",
  "dlmd.me",
  "cscvdl.com",
  "cscfdl.com",
  // Ảnh: 4/40.014 link ảnh trong kho lưu trữ thật nằm trên host này
  "cscpdl.com",
] as const;

/**
 * Link https trỏ về CDN Zalo thì trả lại link (đã chuẩn hóa), không thì null. Dùng cho mọi URL do
 * NGƯỜI GỬI khai (ảnh bìa link, avatar danh thiếp...): trình duyệt của người vận hành mở dashboard
 * sẽ tải ảnh đó, link trỏ máy chủ lạ là lộ IP và giờ xem của họ cho người gửi.
 */
export function urlCdnZalo(v: unknown): string | null {
  if (typeof v !== "string" || !v.trim()) return null;
  try {
    const u = new URL(v.trim());
    if (u.protocol !== "https:" || u.username || u.password) return null;
    const host = u.hostname.toLowerCase();
    return HOST_TEP_ZALO.some((d) => host === d || host.endsWith(`.${d}`)) ? u.toString() : null;
  } catch {
    return null;
  }
}
