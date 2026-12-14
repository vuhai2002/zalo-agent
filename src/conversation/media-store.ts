import fs from "node:fs";
import path from "node:path";
import { pruneOldTraces } from "../agent/agent-trace-store.js";
import { dataDir } from "../config/env.js";
import { mediaDir, MEDIA_TYPE_BY_EXT, sanitizeSegment } from "./media-duong-dan.js";
import { startDailyTask } from "../shared/daily-task-schedule.js";
import { uocTokenAnh } from "../agent/token-estimate.js";
import { readImageSize } from "../zalo/zalo-image-variant.js";
import { createLogger } from "../shared/logger.js";
import { pruneExpiredImageDescriptions } from "./image-description-store.js";
import { getTuning } from "../config/runtime-tuning-settings.js";

const log = createLogger("media-store");

// Bên LƯU ảnh nằm ở `luu-anh-nhan-duoc.ts` (tải, chuẩn hóa, ghi); re-export để chỗ gọi cũ không đổi
export { persistBatchImages, type ImageDownloader, type ImageNormalizer, type PersistableMessage } from "./luu-anh-nhan-duoc.js";

/** Đường dẫn các ảnh đã lưu thành công của 1 tin - để ghi vào cột images */
export function imagePathsOf(images: { localPath?: string }[]): string[] {
  return images.map((i) => i.localPath).filter((p): p is string => Boolean(p));
}

/**
 * Đọc ảnh đã lưu theo đường dẫn tương đối trong DB. File mất (đã bị dọn theo
 * MEDIA_RETENTION_DAYS) hoặc đường dẫn thoát khỏi data/media đều trả null.
 */
/**
 * Xóa toàn bộ ảnh đã tải của MỘT thread, trả về danh sách `relPath` vừa xóa.
 *
 * Trả danh sách chứ không trả số lượng vì `image_descriptions` khóa theo
 * `rel_path` và KHÔNG có cột account/thread - đây là đường duy nhất biết được
 * mô tả nào thuộc thread nào. Nên phải liệt kê TRƯỚC khi xóa thư mục; đảo thứ
 * tự là mất dấu và mô tả ảnh nằm lại vĩnh viễn.
 *
 * Dùng đúng `sanitizeSegment` của đường ghi, không tự ghép tay: lệch một phép
 * chuẩn hóa là xóa nhầm thư mục khác hoặc không xóa gì mà vẫn báo thành công.
 */
export function xoaMediaCuaThread(accountId: string, threadId: string): string[] {
  const thuMuc = path.join(mediaDir, sanitizeSegment(accountId), sanitizeSegment(threadId));
  let ten: string[] = [];
  try {
    ten = fs.readdirSync(thuMuc, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name);
  } catch {
    // Thread chưa từng có ảnh thì không có thư mục - không phải lỗi
    return [];
  }

  const relPaths = ten.map((n) =>
    ["media", sanitizeSegment(accountId), sanitizeSegment(threadId), n].join("/"),
  );
  try {
    fs.rmSync(thuMuc, { recursive: true, force: true });
  } catch (err) {
    // Xóa file hỏng (file đang mở, quyền) KHÔNG được làm hỏng cả lượt xóa: phần
    // trong DB mới là thứ quyết định bot còn nhớ gì
    log.warn({ err, accountId, threadId }, "Không xóa được thư mục ảnh của thread");
  }
  return relPaths;
}

export function loadStoredImage(relPath: string): { base64: string; mediaType: string } | null {
  try {
    const absPath = path.resolve(dataDir, relPath);
    if (!absPath.startsWith(mediaDir + path.sep)) return null;
    const data = fs.readFileSync(absPath);
    const ext = path.extname(absPath).slice(1).toLowerCase();
    return { base64: data.toString("base64"), mediaType: MEDIA_TYPE_BY_EXT[ext] ?? "image/jpeg" };
  } catch {
    return null;
  }
}

/** Byte đầu đủ để gặp khung SOF của JPEG kể cả sau khối EXIF lớn */
const BYTE_DOC_CO = 96 * 1024;

/**
 * Token thị giác của một ảnh đã lưu, đọc từ CỠ trong byte đầu (không nạp cả tệp) - để lập ngân sách
 * ảnh cho lượt TRƯỚC khi dựng. null = tệp không còn (đã dọn theo MEDIA_RETENTION_DAYS) / không đọc được.
 * Không cache: tệp có thể bị dọn giữa hai lượt, mà đọc 96 KB đầu của vài chục tệp là rẻ.
 */
export function tokenAnhDaLuu(relPath: string): number | null {
  try {
    const absPath = path.resolve(dataDir, relPath);
    if (!absPath.startsWith(mediaDir + path.sep)) return null;
    const fd = fs.openSync(absPath, "r");
    try {
      const buf = Buffer.alloc(BYTE_DOC_CO);
      const n = fs.readSync(fd, buf, 0, BYTE_DOC_CO, 0);
      const co = readImageSize(buf.subarray(0, n));
      // Đọc không ra cỡ (tệp cũ lạ định dạng) vẫn là ảnh xem được: tính theo trần cỡ lưu hiện tại
      return co ? uocTokenAnh(co.width, co.height) : uocTokenAnh(getTuning("IMAGE_MAX_EDGE_PX"), getTuning("IMAGE_MAX_EDGE_PX"));
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
}

/** Xóa file media cũ hơn MEDIA_RETENTION_DAYS + gỡ thư mục rỗng. Trả về số file đã xóa. */
export function cleanupExpiredMedia(): number {
  const cutoff = Date.now() - getTuning("MEDIA_RETENTION_DAYS") * 24 * 60 * 60 * 1000;
  return removeExpiredIn(mediaDir, cutoff);
}

function removeExpiredIn(dir: string, cutoff: number): number {
  let removed = 0;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0; // thư mục chưa tồn tại (chưa nhận ảnh nào)
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    try {
      if (entry.isDirectory()) {
        removed += removeExpiredIn(full, cutoff);
        if (fs.readdirSync(full).length === 0) fs.rmdirSync(full);
      } else if (fs.statSync(full).mtimeMs < cutoff) {
        fs.unlinkSync(full);
        removed++;
      }
    } catch (err) {
      log.debug({ file: full, err }, "Không dọn được file media - bỏ qua");
    }
  }
  return removed;
}

/** Dọn ngay lúc gọi + lặp lại mỗi 24h */
export function startMediaCleanupSchedule(): void {
  // Callback phải ĐỒNG BỘ: startDailyTask bọc try/catch quanh lời gọi, hàm
  // async thì promise reject lọt ra ngoài thành unhandled rejection
  startDailyTask("media-cleanup", () => {
    const removed = cleanupExpiredMedia();
    // Mô tả ảnh của sidecar dọn cùng nhịp: quá hạn thì cả pixel lẫn mô tả cùng đi
    const prunedDescriptions = pruneExpiredImageDescriptions(getTuning("MEDIA_RETENTION_DAYS"));
    // Trace step agent dọn cùng nhịp - bảng phình nhanh nhất trong DB
    const prunedTraces = pruneOldTraces();
    if (removed > 0 || prunedDescriptions > 0 || prunedTraces > 0) {
      log.info(
        { removed, prunedDescriptions, prunedTraces },
        "Đã dọn file media + mô tả ảnh + trace hết hạn",
      );
    }
  });
}
