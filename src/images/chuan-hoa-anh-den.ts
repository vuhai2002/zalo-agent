import { getTuning } from "../config/runtime-tuning-settings.js";
import { chayTienTrinhCon, LoiTienTrinhConBiNgat, urlScriptCon, type TranTienTrinhCon } from "../shared/chay-tien-trinh-con-co-tran.js";
import { xepHangTrichXuat } from "../shared/hang-doi-trich-xuat.js";
import type { LyDoAnhHong } from "../zalo/zalo-message-parser.js";
import type { DuLieuChuanHoa, KetQuaMotTam, TamCanChuanHoa } from "./chuan-hoa-anh-child.js";
import { quyetDinhChuanHoa } from "./quyet-dinh-chuan-hoa-anh.js";

/**
 * Chuẩn hóa các ảnh vừa tải (tin ảnh, ảnh dạng tệp, tấm của chùm) trước khi lưu: MỌI ảnh giải mã lại
 * + thu nhỏ về `IMAGE_MAX_EDGE_PX` + JPEG trong TIẾN TRÌNH CON có trần RAM/thời gian, xếp chung hàng
 * đợi một-việc với đọc tài liệu (vì sao không giữ nguyên ảnh nhỏ: xem `quyet-dinh-chuan-hoa-anh.ts`).
 *
 * Gom theo NHÓM để chùm 50 ảnh không phải khởi động 50 tiến trình. Một tấm làm con vượt trần RAM thì
 * cả nhóm mất - CHIA ĐÔI nhóm chạy lại để khoanh tấm độc (chạy lại từng tấm riêng thì một tấm độc cuối
 * mỗi nhóm 25 tấm là 26 lần khởi động con, người lạ gửi 200 tấm là chặn hàng đợi cả máy nhiều phút).
 */
export type AnhDaChuanHoa =
  | { ok: true; data: Buffer; mediaType: string; rong: number; cao: number }
  | { ok: false; lyDo: LyDoAnhHong };

export type ChayNhomThuNho = (danhSach: TamCanChuanHoa[]) => Promise<KetQuaMotTam[]>;

const SCRIPT = urlScriptCon("./chuan-hoa-anh-child", import.meta.url);
const NHOM_TOI_DA_TAM = 25;
/**
 * Tổng byte một nhóm: IPC chép nguyên buffer sang con. Ngân sách RAM của con 400 MB = nền node + canvas
 * ~170 MB (đo) + đầu vào cả nhóm + MỘT ảnh đang giải mã (rộng x cao x 4, tối đa `IMAGE_MAX_MEGAPIXELS`).
 */
const NHOM_TOI_DA_BYTE = 24 * 1024 * 1024;
const CHAT_LUONG_JPEG = 85;

/**
 * Trần RSS của con giải mã ảnh: cố định 400 MB = mức trần trên đã chốt cho mọi tiến trình con
 * (container 768 MB, bot đo ~120 MB, một con mỗi lúc). Không dùng `EXTRACT_MAX_RSS_MB` (mặc định
 * 320): đo giải mã HEIC thật, bộ giải mã wasm giữ ~110 MB cho ảnh 12 MP và ~220 MB cho 24 MP (iPhone
 * Pro chụp 24 MP mặc định) - cộng nền node + canvas là sát 320.
 */
const TRAN_RSS_GIAI_MA_ANH_MB = 400;

/** Hạn giờ theo SỐ TẤM: `ATTACHMENT_EXTRACT_TIMEOUT_MS` là hạn cho MỘT tài liệu, không phải cho 25 ảnh */
const tranCon = (soTam: number): TranTienTrinhCon => ({
  hanMs: Math.min(120_000, 20_000 + 4_000 * soTam),
  tranRssMb: TRAN_RSS_GIAI_MA_ANH_MB,
  tranHeapMb: getTuning("KB_EXTRACT_MAX_RAM_MB"),
});

export const chayNhomMacDinh: ChayNhomThuNho = (danhSach) =>
  xepHangTrichXuat(() =>
    chayTienTrinhCon<DuLieuChuanHoa, KetQuaMotTam[]>({
      script: SCRIPT,
      duLieu: {
        danhSach,
        thongSo: { canhDai: getTuning("IMAGE_MAX_EDGE_PX"), chatLuong: CHAT_LUONG_JPEG, tranMegaPixel: getTuning("IMAGE_MAX_MEGAPIXELS") },
      },
      tran: tranCon(danhSach.length),
    }),
  );

type Tam = { viTri: number; tam: TamCanChuanHoa };
type KetQuaChay = { viTri: number; kq: KetQuaMotTam } | { viTri: number; loi: LyDoAnhHong };

/** Lỗi của cả lượt chạy con (không phải lỗi từng tấm): vượt RAM = ảnh quá lớn, còn lại = không đọc được */
function lyDoTuLoiCon(err: unknown): LyDoAnhHong {
  return err instanceof LoiTienTrinhConBiNgat && err.lyDo === "vuot-ram" ? "qua-lon" : "khong-doc-duoc";
}

/** Chạy một nhóm; nhóm sập thì khoanh lại tấm độc (chia đôi nếu vượt RAM, không thì từng tấm) */
async function chayMotNhom(nhom: Tam[], chayNhom: ChayNhomThuNho): Promise<KetQuaChay[]> {
  try {
    const kq = await chayNhom(nhom.map((n) => n.tam));
    return nhom.map((n, i) => (kq[i] ? { viTri: n.viTri, kq: kq[i]! } : { viTri: n.viTri, loi: "khong-doc-duoc" as const }));
  } catch (err) {
    if (nhom.length === 1) return [{ viTri: nhom[0]!.viTri, loi: lyDoTuLoiCon(err) }];
    // Vượt RAM (một tấm quá to, bị giết nhanh): CHIA ĐÔI khoanh tấm độc. Lỗi khác (hết giờ, sập) thì từng
    // tấm riêng: chia đôi khi cả nhóm hết giờ là mỗi tầng lại chờ trọn hạn giờ, và khi phần lớn nhóm hỏng
    // thì chia đôi tốn gần gấp đôi số lần chạy (25 tấm hỏng: 49 lần thay vì 26).
    if (err instanceof LoiTienTrinhConBiNgat && err.lyDo === "vuot-ram") {
      const giua = Math.ceil(nhom.length / 2);
      return [...(await chayMotNhom(nhom.slice(0, giua), chayNhom)), ...(await chayMotNhom(nhom.slice(giua), chayNhom))];
    }
    const ra: KetQuaChay[] = [];
    for (const n of nhom) ra.push(...(await chayMotNhom([n], chayNhom)));
    return ra;
  }
}

/** Chia nhóm theo số tấm + tổng byte rồi chạy lần lượt (hàng đợi một-việc nên chạy song song cũng vô ích) */
async function chayTheoNhom(ds: Tam[], chayNhom: ChayNhomThuNho): Promise<KetQuaChay[]> {
  const ra: KetQuaChay[] = [];
  let nhom: Tam[] = [];
  let byte = 0;
  for (const t of ds) {
    if (nhom.length > 0 && (nhom.length >= NHOM_TOI_DA_TAM || byte + t.tam.buf.length > NHOM_TOI_DA_BYTE)) {
      ra.push(...(await chayMotNhom(nhom, chayNhom)));
      nhom = [];
      byte = 0;
    }
    nhom.push(t);
    byte += t.tam.buf.length;
  }
  if (nhom.length > 0) ra.push(...(await chayMotNhom(nhom, chayNhom)));
  return ra;
}

function ghiKetQuaNen(ra: AnhDaChuanHoa[], r: KetQuaChay): void {
  if ("loi" in r) ra[r.viTri] = { ok: false, lyDo: r.loi };
  else if (r.kq.ok && "jpeg" in r.kq) ra[r.viTri] = { ok: true, data: r.kq.jpeg, mediaType: "image/jpeg", rong: r.kq.rong, cao: r.kq.cao };
  else ra[r.viTri] = { ok: false, lyDo: !r.kq.ok && r.kq.quaLon ? "qua-lon" : "khong-doc-duoc" };
}

export async function chuanHoaCacAnh(bufs: Buffer[], chayNhom: ChayNhomThuNho = chayNhomMacDinh): Promise<AnhDaChuanHoa[]> {
  const ra: AnhDaChuanHoa[] = new Array(bufs.length);
  const heic: Tam[] = [];
  const canvas: Tam[] = [];
  const thongSo = { canhDai: getTuning("IMAGE_MAX_EDGE_PX"), tranMegaPixel: getTuning("IMAGE_MAX_MEGAPIXELS") };
  bufs.forEach((buf, viTri) => {
    const qd = quyetDinhChuanHoa(buf, thongSo);
    if (qd.loai === "loi") ra[viTri] = { ok: false, lyDo: qd.lyDo };
    else (qd.dinhDang === "heic" ? heic : canvas).push({ viTri, tam: { buf, dinhDang: qd.dinhDang } });
  });

  // HEIC bước 1: MỖI TẤM MỘT CON, không canvas trong con (giải mã HEIC nặng - xem giaiMaHeicThuNho).
  // RGBA ra tới đâu đẩy sang nhóm nén tới đó, nén ngay khi nhóm đầy: dồn hết RGBA của 25 tấm HEIC
  // trong tiến trình cha rồi mới nén là ~180-420 MB (rà soát tính), đủ vượt container.
  let choNen: Tam[] = [];
  let byteChoNen = 0;
  for (const t of heic) {
    for (const r of await chayMotNhom([t], chayNhom)) {
      if ("loi" in r) ra[r.viTri] = { ok: false, lyDo: r.loi };
      else if (r.kq.ok && "rgba" in r.kq) {
        choNen.push({ viTri: r.viTri, tam: { buf: r.kq.rgba, dinhDang: "rgba", rong: r.kq.rong, cao: r.kq.cao } });
        byteChoNen += r.kq.rgba.length;
      } else ra[r.viTri] = { ok: false, lyDo: r.kq.ok ? "khong-doc-duoc" : r.kq.quaLon ? "qua-lon" : "khong-doc-duoc" };
    }
    if (choNen.length >= NHOM_TOI_DA_TAM || byteChoNen >= NHOM_TOI_DA_BYTE) {
      for (const r of await chayTheoNhom(choNen, chayNhom)) ghiKetQuaNen(ra, r);
      choNen = [];
      byteChoNen = 0;
    }
  }

  // Ảnh canvas giải được + RGBA còn lại của HEIC: giải mã/nén thành JPEG theo nhóm
  for (const r of await chayTheoNhom([...choNen, ...canvas], chayNhom)) ghiKetQuaNen(ra, r);
  return ra;
}
