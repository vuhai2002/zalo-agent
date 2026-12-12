import { chamDocTep, ghiLoiTep, layTep, luuNoiDungTep, type TepDinhKem } from "../attachments/attachment-store.js";
import type { KetQuaTaiTep } from "../attachments/tai-tep-zalo.js";
import { chepCacDoan, chuanBiChepLoi, type MaLoiChepLoi, type PhuThuocChepLoi } from "./chep-loi-am-thanh.js";
import { BoNhoTamBanThieu } from "./bo-nho-tam-ban-thieu.js";
import { mocGio } from "./moc-gio.js";

/**
 * Lời thoại của MỘT dòng `tep_dinh_kem` loại nghe (tin thoại, video, tệp âm
 * thanh): cache còn hạn thì trả ngay, không thì tải -> cắt -> chép -> cache.
 *
 * Dùng chung cho tin thoại chép trong lượt và tool `nghe_noi_dung`. Khóa theo
 * tệp: tin thoại đang chép dở mà model gọi tool cho chính nó thì lời gọi sau
 * chờ rồi đọc cache, không chép (và trừ suất) hai lần.
 *
 * Cửa chặn rẻ trước tải: có router không, còn suất phút không. Video/ghi âm
 * nặng tải trong HÀNG ĐỢI TẢI VIDEO (chung trần RAM với `tai_video`); tin thoại
 * có hàng riêng (vài MB, không xếp sau video 100 MB). Suất hàng đợi chỉ giữ tới
 * khi CẮT xong. Tin thoại có trần riêng `TRAN_GIAY_TIN_THOAI`: Zalo cho thu tối
 * đa 5 phút, "tin thoại" dài hơn là dựng tay (qua `sendVoice` với URL tự upload)
 * để vắt suất và nhét bản chép khổng lồ vào lịch sử.
 *
 * Không bao giờ ném. Lỗi vĩnh viễn với tệp (link chết, host lạ, hỏng) được ghi
 * lại; định dạng lạ thì KHÔNG (trang lỗi CDN > 2 KB cũng ra "lạ" - ghi vĩnh viễn
 * là khóa oan một tệp tải lại được).
 */

/**
 * `lay-video`: không lấy được video từ LINK (riêng tư, cần đăng nhập, nguồn chặn,
 * thiếu yt-dlp, link ngoài whitelist) - `chiTiet` khi đó LÀ câu cho model, dựng
 * từ hằng số của máy chủ (`cau-loi-lay-video.ts`, whitelist), không phải chữ lỗi
 * của bên thứ ba.
 */
export type MaLoiNghe = MaLoiChepLoi | "het-han" | "host-la" | "qua-lon" | "mang" | "lay-video";

export type KetQuaLoiThoai =
  | { ok: true; chu: string; nhan: string; tongGiay: number | null; doanHong: number }
  | { ok: false; ma: MaLoiNghe; chiTiet: string };

/** Zalo cho thu tin thoại tối đa 300 giây; chừa biên cho khung lẻ */
export const TRAN_GIAY_TIN_THOAI = 330;

export type PhuThuocLoiThoaiTep = PhuThuocChepLoi & {
  taiTep: (href: string, maxBytes: number, duoiKhai: string, hanTongMs: number, signal?: AbortSignal) => Promise<KetQuaTaiTep>;
  /** Chạy việc nặng (tải + cắt) trong hàng đợi tải video */
  xepHangTai: <T>(viec: () => Promise<T>) => Promise<T>;
  /** Hàng riêng cho tin thoại, theo người gửi */
  xepHangTaiThoai: <T>(nguoiGuiKey: string, viec: () => Promise<T>) => Promise<T>;
  /** Trần byte giữ trong RAM cho tệp loại này */
  tranByte: (t: TepDinhKem) => number;
};

type TuyChon = { nguoiGuiKey: string; now: Date; signal?: AbortSignal };

const khoa = new Map<number, Promise<unknown>>();
const banThieu = new BoNhoTamBanThieu<number, Extract<KetQuaLoiThoai, { ok: true }>>();

/** Chỉ dùng cho test */
export function xoaBoNhoTamTep(): void {
  banThieu.xoa();
}

export function layLoiThoaiTep(tepId: number, o: TuyChon, deps: PhuThuocLoiThoaiTep): Promise<KetQuaLoiThoai> {
  const truoc = khoa.get(tepId) ?? Promise.resolve();
  const lan = truoc
    .then(() => thucHien(tepId, o, deps))
    .catch((): KetQuaLoiThoai => ({ ok: false, ma: "mang", chiTiet: "lỗi không lường trước" }));
  khoa.set(tepId, lan);
  void lan.then(() => {
    if (khoa.get(tepId) === lan) khoa.delete(tepId);
  });
  return lan;
}

const MA_LOI_DA_GHI: Partial<Record<NonNullable<TepDinhKem["maLoi"]>, MaLoiNghe>> = {
  "het-han": "het-han",
  "host-la": "host-la",
  hong: "hong",
};

async function thucHien(tepId: number, o: TuyChon, deps: PhuThuocLoiThoaiTep): Promise<KetQuaLoiThoai> {
  const t = layTep(tepId);
  if (!t || t.xoaLuc <= o.now.toISOString()) return { ok: false, ma: "het-han", chiTiet: "tệp đã quá hạn giữ" };

  const cache = t.dinhDang === "am-thanh" && t.noiDung?.[0] && t.cacheHetHan !== null && t.cacheHetHan > o.now.toISOString();
  if (cache) {
    chamDocTep(tepId, o.now);
    return { ok: true, chu: t.noiDung![0]!.chu, nhan: t.noiDung![0]!.nhan, tongGiay: null, doanHong: 0 };
  }
  const thieu = banThieu.lay(tepId, o.now.getTime());
  if (thieu) return thieu;
  const daGhi = t.maLoi ? MA_LOI_DA_GHI[t.maLoi] : undefined;
  if (daGhi) return { ok: false, ma: daGhi, chiTiet: "lỗi đã ghi từ lần trước" };
  if (!deps.coRouter()) return { ok: false, ma: "cau-hinh", chiTiet: "chưa cấu hình router chép lời" };
  if (!deps.gioiHanPhut.conSuat(o.nguoiGuiKey)) return { ok: false, ma: "het-suat", chiTiet: "Đã hết số phút chép lời trong 1 giờ qua" };

  const laThoai = t.loai === "thoai";
  const taiVaCat = async () => {
    if (o.signal?.aborted) return { ok: false as const, ma: "het-gio" as const, chiTiet: "hết giờ trước khi tải" };
    const tai = await deps.taiTep(t.href, deps.tranByte(t), t.duoiKhai, laThoai ? 60_000 : 300_000, o.signal);
    if (!tai.ok) return { ok: false as const, ma: o.signal?.aborted ? ("het-gio" as const) : tai.ma, chiTiet: `tải tệp: ${tai.ma}` };
    return chuanBiChepLoi(tai.buf, o.nguoiGuiKey, deps, laThoai ? { tranGiay: TRAN_GIAY_TIN_THOAI } : {});
  };
  const cb = laThoai ? await deps.xepHangTaiThoai(o.nguoiGuiKey, taiVaCat) : await deps.xepHangTai(taiVaCat);
  if (!cb.ok) {
    if (cb.ma === "het-han" || cb.ma === "host-la" || cb.ma === "hong") ghiLoiTep(tepId, cb.ma);
    return { ok: false, ma: cb.ma, chiTiet: cb.chiTiet };
  }

  const kq = await chepCacDoan(cb, { nguoiGuiKey: o.nguoiGuiKey, viecKey: `tep:${tepId}`, signal: o.signal }, deps);
  if (!kq.ok) return { ok: false, ma: kq.ma, chiTiet: kq.chiTiet };
  const nhan = kq.tongGiay !== null ? `Lời thoại, dài ${mocGio(kq.tongGiay)}` : "Lời thoại";
  const ra = { ok: true as const, chu: kq.chu, nhan, tongGiay: kq.tongGiay, doanHong: kq.doanHong };
  if (kq.doanHong > 0) {
    // Bản THIẾU đoạn không vào cache bền (hỏi lại sau còn cơ hội chép đủ), nhưng
    // giữ ngắn trong RAM: đọc tiếp bằng tuKyTu không được chép lại cả tệp, trừ
    // suất lần nữa, rồi ra chữ khác làm lệch vị trí ký tự
    banThieu.dat(tepId, ra, o.now.getTime());
    return ra;
  }
  try {
    luuNoiDungTep(tepId, { dinhDang: "am-thanh", noiDung: [{ nhan, chu: kq.chu, nguon: "chu" }], trangDaOcr: [] }, o.now);
  } catch {
    // Ghi cache hỏng không được làm mất bản chép đã trả tiền (suất phút)
  }
  return ra;
}
