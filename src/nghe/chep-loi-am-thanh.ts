import type { HourlyRateLimit } from "../shared/hourly-rate-limit.js";
import { catAmThanhThanhDoan, TUY_CHON_CAT_MAC_DINH } from "./cat-am-thanh-thanh-doan.js";
import type { KetQuaGoiRouter } from "./goi-router-chep-loi.js";
import type { DoanAmThanh, MaLoiCat } from "./kieu-am-thanh.js";
import { mocGio } from "./moc-gio.js";

/**
 * Chép lời MỘT tệp âm thanh/video đang nằm trong RAM.
 *
 * Thứ tự cố ý: cắt (biết tổng thời lượng) -> chặn trần phút mỗi tệp -> trừ
 * suất phút -> mới gọi router. Hai cửa chặn đầu không tốn lượt gọi nào.
 *
 * Mỗi ĐOẠN giữ một suất router rồi nhả, không giữ cả tệp: router chỉ có 2 suất
 * trên toàn máy, tệp 45 phút giữ trọn một suất là tin thoại 10 giây của người
 * khác phải chờ gần 3 phút. Giữ theo đoạn thì nó chỉ chờ một đoạn (~6 giây).
 *
 * Đoạn hỏng giữa chừng không làm hỏng cả tệp: bản chép giữ chỗ trống có mốc
 * thời gian để model nói thật phần nào không nghe được. Chỉ lỗi CẤU HÌNH mới
 * dừng ngay - các đoạn sau chắc chắn cũng hỏng y vậy.
 *
 * `signal` (hết hạn lượt / người dùng hủy) dừng giữa các đoạn và giữa lời gọi
 * router: hết giờ thì trả `het-gio`, hoàn TOÀN BỘ suất, không chép dở vào cache.
 */

export type MaLoiChepLoi = MaLoiCat | "qua-dai-tep" | "het-suat" | "cau-hinh" | "router-loi" | "het-gio";

export type KetQuaChepLoi =
  | { ok: true; chu: string; tongGiay: number | null; soDoan: number; doanHong: number }
  | { ok: false; ma: MaLoiChepLoi; chiTiet: string; tongGiay: number | null };

export type PhuThuocChepLoi = {
  goiRouter: (doan: DoanAmThanh, signal?: AbortSignal) => Promise<KetQuaGoiRouter>;
  /** Có router chép lời dùng được không - kiểm TRƯỚC khi tải/cắt/trừ suất */
  coRouter: () => boolean;
  /** Chờ một suất gọi router; trả hàm nhả */
  giuLuotRouter: (viecKey: string) => Promise<() => void>;
  gioiHanPhut: HourlyRateLimit;
  tranPhutMoiTep: () => number;
};

/** Định dạng không biết trước thời lượng (WAV/OGG gửi nguyên) - router cắt ở 120 giây, tính 2 phút */
const PHUT_KHI_KHONG_BIET = 2;

type KetQuaDoan = { doan: DoanAmThanh; kq: KetQuaGoiRouter };

function ghep(kq: KetQuaDoan[]): string {
  if (kq.length === 1) return kq[0]!.kq.ok ? kq[0]!.kq.chu.trim() : "";
  return kq
    .map(({ doan, kq: r }) => {
      const nhan = `[${mocGio(doan.batDauGiay)} - ${mocGio(doan.ketThucGiay)}]`;
      if (!r.ok) return `${nhan} (đoạn này không chép được)`;
      return `${nhan} ${r.chu.trim() || "(không có lời nói)"}`;
    })
    .join("\n");
}

type ThatBai = Extract<KetQuaChepLoi, { ok: false }>;

/** Đã cắt, đã qua trần phút, ĐÃ TRỪ suất - chỉ còn việc gọi router */
export type DaChuanBi = { ok: true; doan: DoanAmThanh[]; tongGiay: number | null; phut: number };

/**
 * Pha 1, đồng bộ và không chạm mạng: cắt + chặn trần phút mỗi tệp + trừ suất.
 *
 * Tách khỏi pha gọi router để caller giữ hàng đợi tải video ĐÚNG lúc còn cầm
 * buffer gốc: đoạn ra là bản CHÉP chỉ phần âm thanh (Buffer.concat), nên sau
 * bước này buffer video 100 MB thả được cho GC trong khi chép lời mất vài phút.
 */
export function chuanBiChepLoi(
  buf: Buffer,
  nguoiGuiKey: string,
  deps: Pick<PhuThuocChepLoi, "gioiHanPhut" | "tranPhutMoiTep" | "coRouter">,
  /** Trần riêng chặt hơn trần mỗi tệp (tin nhắn thoại: Zalo cho thu tối đa 5 phút) */
  o: { tranGiay?: number } = {},
): DaChuanBi | ThatBai {
  if (!deps.coRouter()) return { ok: false, ma: "cau-hinh", chiTiet: "chưa cấu hình router chép lời", tongGiay: null };
  const tranGiay = Math.min(o.tranGiay ?? Number.POSITIVE_INFINITY, deps.tranPhutMoiTep() * 60);
  // Trần đi THẲNG vào bộ cắt: tệp dài hơn bị dừng ngay lúc tách khung, trước
  // khi dựng đoạn nào - không phải cắt hết rồi mới so
  const cat = catAmThanhThanhDoan(buf, { ...TUY_CHON_CAT_MAC_DINH, tranTongGiay: tranGiay });
  if (!cat.ok && cat.ma === "qua-dai") {
    return { ok: false, ma: "qua-dai-tep", chiTiet: `${cat.chiTiet}, trần ${mocGio(tranGiay)}`, tongGiay: null };
  }
  if (!cat.ok) return { ok: false, ma: cat.ma, chiTiet: cat.chiTiet, tongGiay: null };
  const tongGiay = cat.tongGiay;

  const phut = tongGiay === null ? PHUT_KHI_KHONG_BIET : Math.max(1, Math.ceil(tongGiay / 60));
  const suat = deps.gioiHanPhut.check(nguoiGuiKey, undefined, phut);
  if (!suat.ok) return { ok: false, ma: "het-suat", chiTiet: suat.reason, tongGiay };
  return { ok: true, doan: cat.doan, tongGiay, phut };
}

type TuyChonChep = { nguoiGuiKey: string; viecKey: string; signal?: AbortSignal };

export async function chepLoiAmThanh(buf: Buffer, o: TuyChonChep, deps: PhuThuocChepLoi): Promise<KetQuaChepLoi> {
  const cb = chuanBiChepLoi(buf, o.nguoiGuiKey, deps);
  return cb.ok ? chepCacDoan(cb, o, deps) : cb;
}

/** Pha 2: gọi router từng đoạn, ghép bản chép, hoàn suất phần hỏng */
export async function chepCacDoan(cb: DaChuanBi, o: TuyChonChep, deps: PhuThuocChepLoi): Promise<KetQuaChepLoi> {
  const { tongGiay, phut } = cb;
  const hetGio = (): KetQuaChepLoi => {
    deps.gioiHanPhut.hoanSuat(o.nguoiGuiKey, undefined, phut);
    return { ok: false, ma: "het-gio", chiTiet: "hết thời gian chờ chép lời", tongGiay };
  };
  const ketQua: KetQuaDoan[] = [];
  for (const doan of cb.doan) {
    if (o.signal?.aborted) return hetGio();
    const nha = await deps.giuLuotRouter(o.viecKey);
    let kq: KetQuaGoiRouter;
    try {
      // Hết giờ trong lúc xếp hàng chờ suất: nhả ngay, không gọi router
      kq = o.signal?.aborted ? { ok: false, ma: "het-gio", chiTiet: "hết giờ" } : await deps.goiRouter(doan, o.signal);
    } catch {
      // goiRouter không ném theo hợp đồng; lưới đỡ để suất router luôn được nhả
      kq = { ok: false, ma: "tam-thoi", chiTiet: "lỗi không lường trước" };
    } finally {
      nha();
    }
    if (!kq.ok && kq.ma === "het-gio") return hetGio();
    if (!kq.ok && kq.ma === "cau-hinh") {
      deps.gioiHanPhut.hoanSuat(o.nguoiGuiKey, undefined, phut);
      return { ok: false, ma: "cau-hinh", chiTiet: kq.chiTiet, tongGiay };
    }
    ketQua.push({ doan, kq });
  }

  const hong = ketQua.filter((k) => !k.kq.ok);
  if (hong.length === ketQua.length) {
    deps.gioiHanPhut.hoanSuat(o.nguoiGuiKey, undefined, phut);
    const dau = hong[0]!.kq as Extract<KetQuaGoiRouter, { ok: false }>;
    // Tệp gửi nguyên (WAV/OGG...) dài quá 2 phút: không cắt được, nói đúng bệnh
    if (dau.ma === "qua-dai" && tongGiay === null) {
      return { ok: false, ma: "khong-ho-tro", chiTiet: "định dạng này chỉ chép được tệp dưới 2 phút", tongGiay };
    }
    return { ok: false, ma: "router-loi", chiTiet: dau.chiTiet, tongGiay };
  }
  // Hoàn phần phút của các đoạn không chép được - trần đếm thứ người dùng NHẬN được
  const giayHong = hong.reduce((s, k) => s + (k.doan.ketThucGiay - k.doan.batDauGiay), 0);
  if (Math.floor(giayHong / 60) > 0) deps.gioiHanPhut.hoanSuat(o.nguoiGuiKey, undefined, Math.floor(giayHong / 60));

  return { ok: true, chu: ghep(ketQua), tongGiay, soDoan: ketQua.length, doanHong: hong.length };
}
