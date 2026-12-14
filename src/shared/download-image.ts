import { createLogger } from "./logger.js";
import { downloadFromPublicUrl, LoiTaiVe } from "./safe-remote-download.js";
import { HOST_TEP_ZALO } from "../zalo/zalo-cdn-hosts.js";

/** Trần tin ẢNH thường (Zalo đã nén, đo được tối đa ~4 MB). Ảnh gửi DẠNG TỆP dùng trần riêng `IMAGE_FILE_MAX_MB`. */
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

const log = createLogger("download-image");

export type DownloadedImage = { data: Buffer; mediaType: string };

/**
 * Tải một ảnh người dùng gửi để LƯU (tin ảnh, ảnh dạng tệp, tấm của chùm). Link do client
 * người gửi tự khai nên đi đúng các lớp chặn của bộ tải tệp - CHỈ CDN Zalo, chỉ https, kiểm ở mọi hop, có HẠN CHÓT TỔNG (trần idle 15s không bắt được nguồn nhỏ giọt: một link nhỏ giọt giữ hàng
 * đợi lưu ảnh của cả máy). Tách riêng ca VƯỢT TRẦN để bot nói "ảnh quá nặng" thay vì im lặng.
 */
export async function taiAnhCoTran(
  url: string,
  maxBytes: number,
  hanTongMs = 30_000,
  /**
   * Link do MÁY CHỦ Zalo đặt (kênh bot: bot tự gọi API Zalo bằng token để lấy tin, link ảnh nằm trong
   * phản hồi đó) chứ không do client người gửi khai: không bó vào danh sách host CDN (chưa có mẫu thật
   * nào để biết host ảnh của Bot API). Vẫn chỉ IP công khai + hạn chót tổng.
   */
  tuMayChuZalo = false,
  fetcher: typeof downloadFromPublicUrl = downloadFromPublicUrl,
): Promise<DownloadedImage | "qua-nang" | null> {
  try {
    const file = await fetcher(url, tuMayChuZalo ? { maxBytes, hanTongMs } : { maxBytes, hostDuocPhep: HOST_TEP_ZALO, chiHttps: true, hanTongMs });
    return { data: file.data, mediaType: file.mediaType };
  } catch (err) {
    if (err instanceof LoiTaiVe && err.ma === "qua-lon") return "qua-nang";
    log.debug({ err }, "Không tải được ảnh");
    return null;
  }
}
