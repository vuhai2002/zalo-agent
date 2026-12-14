import fs from "node:fs";
import path from "node:path";
import { pruneOldTraces } from "../agent/agent-trace-store.js";
import { dataDir } from "../config/env.js";
import { startDailyTask } from "../shared/daily-task-schedule.js";
import { MAX_IMAGE_BYTES, taiAnhCoTran, type DownloadedImage } from "../shared/download-image.js";
import { chuanHoaCacAnh, type AnhDaChuanHoa } from "../images/chuan-hoa-anh-den.js";
import { uocTokenAnh } from "../agent/token-estimate.js";
import type { IncomingImage, LyDoAnhHong } from "../zalo/zalo-message-parser.js";
import { createLogger } from "../shared/logger.js";
import { pruneExpiredImageDescriptions } from "./image-description-store.js";
import { getTuning } from "../config/runtime-tuning-settings.js";

const log = createLogger("media-store");
const mediaDir = path.join(dataDir, "media");

const EXT_BY_MEDIA_TYPE: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};
const MEDIA_TYPE_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
};

/** Zalo id là số nhưng không tin tưởng: chỉ giữ ký tự an toàn cho tên file */
function sanitizeSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, "_") || "x";
}

export type PersistableMessage = {
  threadId: string;
  msgId: string;
  images: IncomingImage[];
};

export type ImageDownloader = (url: string, maxBytes: number) => Promise<DownloadedImage | "qua-nang" | null>;
export type ImageNormalizer = (bufs: Buffer[]) => Promise<AnhDaChuanHoa[]>;

/** Gom tối đa chừng này tấm / byte đã tải rồi chuẩn hóa một lượt (cùng biên với `chuan-hoa-anh-den.ts`) */
const GOM_TOI_DA_TAM = 25;
const TAI_SONG_SONG = 4;
const GOM_TOI_DA_BYTE = 48 * 1024 * 1024;

type AnhChoLuu = { accountId: string; msg: PersistableMessage; index: number; buf: Buffer };

/**
 * Tải ảnh của cả batch, chuẩn hóa (thu nhỏ / đổi định dạng - `images/chuan-hoa-anh-den.ts`) rồi lưu vào
 * data/media, gắn localPath vào từng ảnh lưu được. Ảnh hỏng gắn `loi` (quá nặng, định dạng chưa hỗ
 * trợ, tải hỏng...) để dòng tin nói rõ thay vì ảnh mất âm thầm. Không được chặn đường trả lời: không
 * bao giờ reject, caller fire-and-forget được.
 *
 * Gom từng nhóm nhỏ thay vì tải hết rồi mới xử lý: chùm 50 ảnh dạng tệp (mỗi tấm tới 50 MB) mà giữ
 * hết trong RAM là OOM; xử lý từng tấm thì 50 lần khởi động tiến trình con.
 *
 * `download`, `chuanHoa` tiêm được để test không cần mạng / tiến trình con thật.
 */
export async function persistBatchImages(
  accountId: string,
  messages: PersistableMessage[],
  download: ImageDownloader = taiAnhCoTran,
  chuanHoa: ImageNormalizer = chuanHoaCacAnh,
): Promise<void> {
  let cho: AnhChoLuu[] = [];
  let byte = 0;
  const xuLyCho = async () => {
    if (cho.length === 0) return;
    const nhom = cho;
    cho = [];
    byte = 0;
    let kq: AnhDaChuanHoa[] = [];
    try {
      kq = await chuanHoa(nhom.map((c) => c.buf));
    } catch (err) {
      log.warn({ accountId, err }, "Chuẩn hóa ảnh hỏng cả nhóm");
    }
    nhom.forEach((c, i) => luuMotAnh(c, kq[i] ?? { ok: false, lyDo: "khong-doc-duoc" }));
  };

  // Tải theo lô SONG SONG (chùm 50 ảnh tải tuần tự là vài giây chết), nhưng ảnh dạng TỆP (tới
  // `IMAGE_FILE_MAX_MB`) đi lô một tấm: 4 tấm 50 MB cùng lúc cộng nhóm chờ chuẩn hóa và tiến trình con
  // giải mã là sát trần RAM container. Thứ tự lưu giữ nguyên thứ tự tin.
  const viec = messages.flatMap((msg) => msg.images.map((image, index) => ({ msg, index, image })));
  for (let i = 0; i < viec.length; ) {
    // Một ĐOẠN LIỀN: ảnh dạng tệp đi một mình, tin ảnh gom tới khi gặp ảnh dạng tệp hoặc đủ lô
    const lo = [viec[i]!];
    while (!viec[i]!.image.laTep && lo.length < TAI_SONG_SONG && i + lo.length < viec.length && !viec[i + lo.length]!.image.laTep) {
      lo.push(viec[i + lo.length]!);
    }
    i += lo.length;
    const tai = await Promise.all(lo.map(({ image }) => taiMotAnh(download, image)));
    for (const [k, { msg, index, image }] of lo.entries()) {
      const t = tai[k]!;
      if (!("data" in t)) {
        image.loi = t.loi;
        log.info({ accountId, msgId: msg.msgId, loi: t.loi, laTep: image.laTep === true }, "Không lưu được ảnh");
        continue;
      }
      if (cho.length >= GOM_TOI_DA_TAM || byte + t.data.length > GOM_TOI_DA_BYTE) await xuLyCho();
      cho.push({ accountId, msg, index, buf: t.data });
      byte += t.data.length;
    }
  }
  await xuLyCho();
}

async function taiMotAnh(download: ImageDownloader, image: IncomingImage): Promise<{ data: Buffer } | { loi: LyDoAnhHong }> {
  try {
    const tai = await download(image.url, image.laTep ? getTuning("IMAGE_FILE_MAX_MB") * 1024 * 1024 : MAX_IMAGE_BYTES);
    if (tai === "qua-nang") return { loi: "qua-nang" };
    return tai ? { data: tai.data } : { loi: "tai-hong" };
  } catch {
    return { loi: "tai-hong" };
  }
}

function luuMotAnh({ accountId, msg, index, buf }: AnhChoLuu, kq: AnhDaChuanHoa): void {
  const image = msg.images[index]!;
  if (!kq.ok) {
    image.loi = kq.lyDo;
    log.info({ accountId, msgId: msg.msgId, loi: kq.lyDo, kb: Math.round(buf.length / 1024) }, "Không lưu được ảnh");
    return;
  }
  try {
    const ext = EXT_BY_MEDIA_TYPE[kq.mediaType] ?? "jpg";
    const relPath = ["media", sanitizeSegment(accountId), sanitizeSegment(msg.threadId), `${sanitizeSegment(msg.msgId)}-${index}.${ext}`].join("/");
    const absPath = path.join(dataDir, relPath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, kq.data);
    image.localPath = relPath;
    // Ảnh là khoản token đắt nhất mỗi lượt - log cỡ thật + token ước lượng (cỡ ĐÃ chuẩn hóa)
    log.info(
      {
        accountId,
        relPath,
        kbGoc: Math.round(buf.length / 1024),
        kb: Math.round(kq.data.length / 1024),
        size: `${kq.rong}x${kq.cao}`,
        tokenUocLuong: uocTokenAnh(kq.rong, kq.cao),
      },
      "Đã lưu ảnh nhận được",
    );
  } catch (err) {
    image.loi = "khong-doc-duoc";
    log.warn({ accountId, msgId: msg.msgId, err }, "Không ghi được ảnh xuống đĩa");
  }
}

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
