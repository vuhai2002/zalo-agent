import { cauLoiLayVideo, LOI_TAM_THOI, LOI_THIEU_CONG_CU } from "../video/cau-loi-lay-video.js";
import type { layVideoQuaChuoi } from "../video/chuoi-nguon-video.js";
import type { kiemUrlVideoConSong } from "../video/kiem-url-video-truoc-khi-gui.js";
import type { taiAmThanhBangYtDlpVaoRam, taiBangYtDlpVaoRam, taiTuUrlVaoRam } from "../video/tai-video-vao-ram.js";
import type { ThongTinVideo } from "../video/thong-tin-video.js";
import { kiemNguonVideo, timUrlTrongChu, type NenTangVideo } from "../video/whitelist-nguon-video.js";
import { BoNhoTamBanThieu } from "./bo-nho-tam-ban-thieu.js";
import { chepCacDoan, chuanBiChepLoi, type PhuThuocChepLoi } from "./chep-loi-am-thanh.js";
import type { KetQuaLoiThoai } from "./lay-loi-thoai-tep.js";
import { mocGio } from "./moc-gio.js";

/**
 * Lời thoại của một LINK video (TikTok / Facebook / Instagram - đúng whitelist
 * của `tai_video`, gồm luôn hai luật chống SSRF của nó).
 *
 * Thứ tự rẻ -> đắt, cái nào chặn được sớm thì chặn:
 *   1. whitelist                 - 0 request
 *   2. còn suất phút không       - 0 request
 *   3. đọc thông tin (thời lượng) trong hàng đợi tải video
 *   4. quá trần phút mỗi tệp     - CHẶN TRƯỚC KHI TẢI
 *   5. lấy byte, cắt -> nhả hàng đợi -> chép lời
 *
 * Lấy byte theo nền tảng:
 *   - Facebook/Instagram: yt-dlp tải LUỒNG TIẾNG trước (nhẹ hơn video 10-20
 *     lần - video 45 phút ở 720p vượt trần RAM), hỏng thì URL video.
 *   - TikTok: URL video của nguồn trước (TikWM, đo 12/12), hỏng thì yt-dlp
 *     tải VIDEO. KHÔNG dùng luồng tiếng: format `audio` của TikTok trong
 *     yt-dlp là NHẠC NỀN (tra `extractor/tiktok.py`), không phải lời nói.
 *
 * Cache bản chép theo URL đã chuẩn hóa trong RAM (1 giờ, 20 link; bản thiếu
 * đoạn 10 phút): hỏi tiếp "tóm tắt lại", "viết caption" không chép lại và không
 * trừ suất lần hai. Khóa theo URL: hai người trong nhóm cùng hỏi một link (hoặc
 * model gọi song song) thì lời gọi sau chờ rồi đọc cache.
 */

export type PhuThuocLoiThoaiLink = PhuThuocChepLoi & {
  layVideo: typeof layVideoQuaChuoi;
  kiemUrl: typeof kiemUrlVideoConSong;
  taiUrl: typeof taiTuUrlVaoRam;
  taiVideoYtDlp: typeof taiBangYtDlpVaoRam;
  taiTiengYtDlp: typeof taiAmThanhBangYtDlpVaoRam;
  xepHangTai: <T>(viec: () => Promise<T>) => Promise<T>;
  tranByte: () => number;
  cauHinhNguon: () => { soLanThu: number; nghiMs: number };
};

const HAN_CACHE_MS = 60 * 60_000;
const TOI_DA_CACHE = 20;
const cache = new Map<string, { het: number; kq: Extract<KetQuaLoiThoai, { ok: true }> }>();
const banThieu = new BoNhoTamBanThieu<string, Extract<KetQuaLoiThoai, { ok: true }>>();
const khoa = new Map<string, Promise<unknown>>();

/** Chỉ dùng cho test */
export function xoaCacheLoiThoaiLink(): void {
  cache.clear();
  banThieu.xoa();
}

type KetQuaByte = { ok: true; buf: Buffer } | { ok: false; ma: "qua-lon" | "lay-video"; chiTiet: string };

async function layByte(v: ThongTinVideo, urlGoc: string, nenTang: NenTangVideo, d: PhuThuocLoiThoaiLink): Promise<KetQuaByte> {
  const tran = d.tranByte();
  let quaLon = false;
  let thieuCongCu = false;
  const quaUrlNguon = async (): Promise<Buffer | null> => {
    const ketDo = await d.kiemUrl(v.videoUrl);
    if (!ketDo.ok) return null;
    if (ketDo.soByte !== null && ketDo.soByte > tran) {
      quaLon = true;
      return null;
    }
    const t = await d.taiUrl(ketDo.urlCuoi, tran);
    return t.ok ? t.byte : null;
  };
  const quaYtDlp = async (): Promise<Buffer | null> => {
    const t = nenTang === "tiktok" ? await d.taiVideoYtDlp(urlGoc, tran) : await d.taiTiengYtDlp(urlGoc, tran);
    if (!t.ok && t.loiCauHinh) thieuCongCu = true;
    return t.ok ? t.byte : null;
  };
  const thuTu = nenTang === "tiktok" ? [quaUrlNguon, quaYtDlp] : [quaYtDlp, quaUrlNguon];
  for (const buoc of thuTu) {
    const buf = await buoc();
    if (buf && buf.length > 0 && buf.length <= tran) return { ok: true, buf };
    if (buf && buf.length > tran) quaLon = true;
  }
  if (thieuCongCu) return { ok: false, ma: "lay-video", chiTiet: LOI_THIEU_CONG_CU };
  if (quaLon) return { ok: false, ma: "qua-lon", chiTiet: "video vượt trần dung lượng" };
  return { ok: false, ma: "lay-video", chiTiet: LOI_TAM_THOI };
}

type TuyChon = { nguoiGuiKey: string; now: number; signal?: AbortSignal };

export function layLoiThoaiLink(urlTho: string, o: TuyChon, d: PhuThuocLoiThoaiLink): Promise<KetQuaLoiThoai> {
  const nguon = kiemNguonVideo(timUrlTrongChu(urlTho) ?? urlTho.trim());
  if (!nguon.ok) return Promise.resolve({ ok: false, ma: "lay-video", chiTiet: nguon.loi });
  const truoc = khoa.get(nguon.url) ?? Promise.resolve();
  const lan = truoc
    .then(() => thucHien(nguon, o, d))
    .catch((): KetQuaLoiThoai => ({ ok: false, ma: "mang", chiTiet: "lỗi không lường trước" }));
  khoa.set(nguon.url, lan);
  void lan.then(() => {
    if (khoa.get(nguon.url) === lan) khoa.delete(nguon.url);
  });
  return lan;
}

async function thucHien(nguon: { url: string; nenTang: NenTangVideo }, o: TuyChon, d: PhuThuocLoiThoaiLink): Promise<KetQuaLoiThoai> {
  const daCo = cache.get(nguon.url);
  if (daCo && daCo.het > o.now) return daCo.kq;
  const thieu = banThieu.lay(nguon.url, o.now);
  if (thieu) return thieu;
  if (!d.coRouter()) return { ok: false, ma: "cau-hinh", chiTiet: "chưa cấu hình router chép lời" };
  if (!d.gioiHanPhut.conSuat(o.nguoiGuiKey, o.now)) {
    return { ok: false, ma: "het-suat", chiTiet: "Đã hết số phút chép lời trong 1 giờ qua" };
  }

  const cb = await d.xepHangTai(async () => {
    if (o.signal?.aborted) return { ok: false as const, ma: "het-gio" as const, chiTiet: "hết giờ trước khi tải" };
    const ket = await d.layVideo(nguon.url, nguon.nenTang, d.cauHinhNguon());
    if (!ket.ok) return { ok: false as const, ma: "lay-video" as const, chiTiet: cauLoiLayVideo(ket) };
    const tranMs = d.tranPhutMoiTep() * 60_000;
    if (ket.video.durationMs > tranMs) {
      return { ok: false as const, ma: "qua-dai-tep" as const, chiTiet: `dài ${mocGio(ket.video.durationMs / 1000)}, trần ${mocGio(tranMs / 1000)}` };
    }
    const byte = await layByte(ket.video, nguon.url, nguon.nenTang, d);
    if (!byte.ok) return byte;
    if (o.signal?.aborted) return { ok: false as const, ma: "het-gio" as const, chiTiet: "hết giờ sau khi tải" };
    return chuanBiChepLoi(byte.buf, o.nguoiGuiKey, d);
  });
  if (!cb.ok) return { ok: false, ma: cb.ma, chiTiet: cb.chiTiet };

  const kq = await chepCacDoan(cb, { nguoiGuiKey: o.nguoiGuiKey, viecKey: `link:${nguon.url}`, signal: o.signal }, d);
  if (!kq.ok) return { ok: false, ma: kq.ma, chiTiet: kq.chiTiet };
  const ra = {
    ok: true as const,
    chu: kq.chu,
    nhan: kq.tongGiay !== null ? `Lời thoại, dài ${mocGio(kq.tongGiay)}` : "Lời thoại",
    tongGiay: kq.tongGiay,
    doanHong: kq.doanHong,
  };
  if (kq.doanHong > 0) {
    banThieu.dat(nguon.url, ra, o.now);
    return ra;
  }
  cache.delete(nguon.url);
  if (cache.size >= TOI_DA_CACHE) cache.delete(cache.keys().next().value!);
  cache.set(nguon.url, { het: o.now + HAN_CACHE_MS, kq: ra });
  return ra;
}
