import fs from "node:fs";
import path from "node:path";
import { dataDir } from "../config/env.js";
import { getTuning } from "../config/runtime-tuning-settings.js";
import { MAX_IMAGE_BYTES, taiAnhCoTran, type DownloadedImage } from "../shared/download-image.js";
import { chuanHoaCacAnh, type AnhDaChuanHoa } from "../images/chuan-hoa-anh-den.js";
import { uocTokenAnh } from "../agent/token-estimate.js";
import type { IncomingImage, LyDoAnhHong } from "../zalo/zalo-message-parser.js";
import { createLogger } from "../shared/logger.js";
import { EXT_BY_MEDIA_TYPE, sanitizeSegment } from "./media-duong-dan.js";

const log = createLogger("media-store");

export type PersistableMessage = {
  threadId: string;
  msgId: string;
  images: IncomingImage[];
};

export type ImageDownloader = (
  url: string,
  maxBytes: number,
  hanTongMs?: number,
  /** Link do máy chủ Zalo đặt (kênh bot, nhận bằng long polling) - không bó vào danh sách host CDN */
  tuMayChuZalo?: boolean,
) => Promise<DownloadedImage | "qua-nang" | null>;
export type ImageNormalizer = (bufs: Buffer[]) => Promise<AnhDaChuanHoa[]>;

/** Gom tối đa chừng này tấm / byte đã tải rồi chuẩn hóa một lượt (cùng biên với `chuan-hoa-anh-den.ts`) */
const GOM_TOI_DA_TAM = 25;
const TAI_SONG_SONG = 4;
const GOM_TOI_DA_BYTE = 48 * 1024 * 1024;

type AnhChoLuu = { accountId: string; msg: PersistableMessage; index: number; buf: Buffer };

/**
 * HÀNG ĐỢI LƯU ẢNH CHUNG CẢ MÁY, chạy TUẦN TỰ từng việc. Không có nó thì mỗi tin ảnh ghi thụ động trong
 * nhóm tự tải + giải mã song song: một thành viên thả 10 ảnh dạng tệp 45 MB là 10 x (45 + 45) MB cùng
 * lúc trong tiến trình cha, cộng tiến trình con giải mã 400 MB - vượt container 768 MB, chết mọi account
 * (rà soát tái hiện). Chạy tuần tự thì đỉnh RAM chỉ là MỘT nhóm (<= 4 ảnh đang tải hoặc 1 ảnh dạng tệp).
 *
 * - Việc của LƯỢT đang chờ trả lời (`nen: false`, mặc định) đi trước việc ghi thụ động (`nen: true`).
 * - Việc nền của cùng cuộc chat còn chờ thì GỘP vào nhau: chùm 50 ảnh ghi thụ động thành vài nhóm
 *   chuẩn hóa, không phải 50 lần khởi động tiến trình con.
 * - Tồn đọng nền có trần: vượt thì bỏ (người gửi spam ảnh trong nhóm không được giữ hàng đợi vô hạn).
 */
type ViecLuu = {
  accountId: string;
  threadId: string;
  messages: PersistableMessage[];
  download: ImageDownloader;
  chuanHoa: ImageNormalizer;
  xong: () => void;
  promise: Promise<void>;
  /** Thế hệ của cuộc chat lúc xếp việc - khác thế hệ hiện tại = ngữ cảnh đã bị xóa, không ghi ảnh nữa */
  theHe: number;
};
const hangLuot: ViecLuu[] = [];
const hangNen: ViecLuu[] = [];
let dangChay = false;
/** Việc đang chạy (đã ra khỏi hàng) - lượt không ảnh vẫn phải đợi nó nếu cùng cuộc chat */
let viecDangChay: ViecLuu | null = null;
/** Thế hệ từng cuộc chat: tăng mỗi lần xóa ngữ cảnh (`huyLuuAnhCuaThread`) */
const theHe = new Map<string, number>();
const khoaThread = (accountId: string, threadId: string) => `${accountId}\u0000${threadId}`;
const theHeCua = (accountId: string, threadId: string) => theHe.get(khoaThread(accountId, threadId)) ?? 0;

/**
 * Xóa ngữ cảnh một cuộc chat (`wipe-thread-context.ts`): bỏ mọi việc lưu ảnh của nó còn xếp hàng, và việc
 * đang chạy dở thì thôi ghi ảnh xuống. Không có bước này thì hàng đợi (tồn đọng tới 300 ảnh nền) dựng lại
 * thư mục media vừa xóa và ghi ảnh của cuộc chat người ta vừa bảo xóa - nằm đó tới hết hạn lưu 7 ngày.
 */
export function huyLuuAnhCuaThread(accountId: string, threadId: string): void {
  const k = khoaThread(accountId, threadId);
  theHe.set(k, (theHe.get(k) ?? 0) + 1);
  for (const hang of [hangLuot, hangNen]) {
    for (let i = hang.length - 1; i >= 0; i--) {
      const v = hang[i]!;
      if (v.accountId !== accountId || v.threadId !== threadId) continue;
      hang.splice(i, 1);
      v.xong();
    }
  }
}
/** Trần số ảnh ghi thụ động đang chờ lưu (cả máy) */
const TRAN_ANH_NEN_CHO = 300;
/**
 * Một việc nền tối đa chừng này ảnh (gộp tới mức này, lời gọi lớn hơn thì CHIA): việc của lượt chen lên
 * trước nhưng vẫn phải đợi việc ĐANG chạy xong - một việc nền 300 ảnh (trang lấy bù) là giữ mọi lượt có
 * ảnh của cả máy nhiều phút.
 */
const TRAN_ANH_MOT_VIEC_NEN = 12;
const soAnh = (ds: PersistableMessage[]) => ds.reduce((n, m) => n + m.images.length, 0);

async function chayHangDoi(): Promise<void> {
  if (dangChay) return;
  dangChay = true;
  try {
    for (let v = hangLuot.shift() ?? hangNen.shift(); v; v = hangLuot.shift() ?? hangNen.shift()) {
      viecDangChay = v;
      try {
        await luuNgay(v.accountId, v.messages, v.download, v.chuanHoa, () => theHeCua(v.accountId, v.threadId) === v.theHe);
      } catch (err) {
        log.warn({ accountId: v.accountId, err }, "Lưu ảnh hỏng cả việc");
      }
      viecDangChay = null;
      v.xong();
    }
  } finally {
    viecDangChay = null;
    dangChay = false;
  }
}

/**
 * Lưu ảnh của các tin (tải, chuẩn hóa, ghi) qua hàng đợi chung. Không bao giờ reject - caller
 * fire-and-forget được. `download`, `chuanHoa` tiêm được để test không cần mạng / tiến trình con thật.
 */
export function persistBatchImages(
  accountId: string,
  messages: PersistableMessage[],
  download: ImageDownloader = taiAnhCoTran,
  chuanHoa: ImageNormalizer = chuanHoaCacAnh,
  tuyChon: { nen?: boolean } = {},
): Promise<void> {
  const threadId = messages[0]?.threadId;
  if (threadId === undefined) return Promise.resolve();
  if (!tuyChon.nen) {
    // Ảnh ghi thụ động của CHÍNH cuộc chat này (tấm chùm không có @, ảnh gốc của tin được trả lời) phải
    // lưu xong TRƯỚC khi lượt dựng nội dung: kéo chúng lên trước việc của lượt - KỂ CẢ lượt không kèm ảnh
    // nào ("@bot đọc mấy ảnh trên" sau một chùm ghi thụ động; trả lời một ảnh vừa ghi thụ động). Không kéo
    // thì lượt đọc lịch sử lúc cột ảnh còn trống, model thấy "[gửi kèm 1 ảnh]" không hình của ảnh vừa gửi.
    const cungThread = (v: ViecLuu) => v.accountId === accountId && v.threadId === threadId;
    const keo: ViecLuu[] = [];
    for (let i = hangNen.length - 1; i >= 0; i--) if (cungThread(hangNen[i]!)) keo.unshift(...hangNen.splice(i, 1));
    hangLuot.push(...keo);
    if (soAnh(messages) === 0) {
      // Lượt không ảnh: không xếp việc nào, chỉ đợi việc cùng cuộc chat (đang chạy + vừa kéo lên)
      const cho = [...(viecDangChay && cungThread(viecDangChay) ? [viecDangChay.promise] : []), ...keo.map((v) => v.promise)];
      return Promise.all(cho).then(() => undefined);
    }
  }
  if (soAnh(messages) === 0) return Promise.resolve();
  if (tuyChon.nen && messages.length > 1 && soAnh(messages) > TRAN_ANH_MOT_VIEC_NEN) {
    const cacPhan: PersistableMessage[][] = [[]];
    for (const m of messages) {
      const cuoi = cacPhan.at(-1)!;
      if (cuoi.length > 0 && soAnh(cuoi) + m.images.length > TRAN_ANH_MOT_VIEC_NEN) cacPhan.push([m]);
      else cuoi.push(m);
    }
    return Promise.all(cacPhan.map((p) => persistBatchImages(accountId, p, download, chuanHoa, tuyChon))).then(() => undefined);
  }
  if (tuyChon.nen) {
    const cu = hangNen.find(
      (v) =>
        v.accountId === accountId &&
        v.threadId === threadId &&
        v.download === download &&
        v.chuanHoa === chuanHoa &&
        soAnh(v.messages) + soAnh(messages) <= TRAN_ANH_MOT_VIEC_NEN,
    );
    if (cu) {
      cu.messages.push(...messages);
      return cu.promise;
    }
    const dangCho = hangNen.reduce((n, v) => n + soAnh(v.messages), 0);
    if (dangCho + soAnh(messages) > TRAN_ANH_NEN_CHO) {
      log.warn({ accountId, dangCho }, "Hàng đợi lưu ảnh nền đã đầy - bỏ ảnh ghi thụ động này");
      for (const m of messages) for (const i of m.images) if (!i.localPath) i.loi = "tai-hong";
      return Promise.resolve();
    }
  }
  let xong!: () => void;
  const promise = new Promise<void>((r) => (xong = r));
  (tuyChon.nen ? hangNen : hangLuot).push({ accountId, threadId, messages: [...messages], download, chuanHoa, xong, promise, theHe: theHeCua(accountId, threadId) });
  void chayHangDoi();
  return promise;
}

/** Hạn chót tổng cho một lần tải: tin ảnh (Zalo đã nén, vài MB) và ảnh dạng tệp (tới IMAGE_FILE_MAX_MB) */
const HAN_TAI_ANH_MS = 30_000;
const HAN_TAI_TEP_MS = 60_000;
const DUOI_KHONG_DOC_DUOC = new Set(["tif", "tiff"]);

/**
 * Tải ảnh của cả batch, chuẩn hóa (`images/chuan-hoa-anh-den.ts`) rồi lưu vào data/media, gắn localPath
 * vào từng ảnh lưu được. Ảnh hỏng gắn `loi` (quá nặng, định dạng chưa hỗ trợ, tải hỏng...) để dòng tin nói
 * rõ. Gom từng nhóm nhỏ thay vì tải hết rồi mới xử lý: chùm 50 ảnh dạng tệp giữ hết trong RAM là OOM.
 */
async function luuNgay(
  accountId: string,
  messages: PersistableMessage[],
  download: ImageDownloader,
  chuanHoa: ImageNormalizer,
  /** false = ngữ cảnh cuộc chat vừa bị xóa: thôi tải, không ghi ảnh */
  conHieuLuc: () => boolean = () => true,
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
    if (!conHieuLuc()) return;
    nhom.forEach((c, i) => luuMotAnh(c, kq[i] ?? { ok: false, lyDo: "khong-doc-duoc" }));
  };

  // Tải theo lô SONG SONG (chùm 50 ảnh tải tuần tự là vài giây chết), nhưng ảnh dạng TỆP (tới
  // `IMAGE_FILE_MAX_MB`) đi lô một tấm: 4 tấm 50 MB cùng lúc cộng nhóm chờ chuẩn hóa và tiến trình con
  // giải mã là sát trần RAM container. Thứ tự lưu giữ nguyên thứ tự tin.
  // Ảnh đã lưu rồi (tin được trả về hàng chờ rồi kéo lại) thì thôi; ảnh dạng tệp biết chắc không đọc
  // được (tif) hoặc khai nặng hơn trần thì báo luôn, không tải về rồi mới từ chối
  const tranTep = getTuning("IMAGE_FILE_MAX_MB") * 1024 * 1024;
  const viec = messages.flatMap((msg) =>
    msg.images.flatMap((image, index) => {
      if (image.localPath) return [];
      if (image.laTep && DUOI_KHONG_DOC_DUOC.has(image.duoiKhai ?? "")) image.loi = "dinh-dang-chua-ho-tro";
      else if (image.laTep && (image.coKhai ?? 0) > tranTep) image.loi = "qua-nang";
      else return [{ msg, index, image }];
      return [];
    }),
  );
  for (let i = 0; i < viec.length && conHieuLuc(); ) {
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
    const tai = image.laTep
      ? await download(image.url, getTuning("IMAGE_FILE_MAX_MB") * 1024 * 1024, HAN_TAI_TEP_MS, image.tuMayChuZalo)
      : await download(image.url, MAX_IMAGE_BYTES, HAN_TAI_ANH_MS, image.tuMayChuZalo);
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
    delete image.loi;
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

