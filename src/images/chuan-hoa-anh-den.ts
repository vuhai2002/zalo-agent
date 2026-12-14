import { getTuning } from "../config/runtime-tuning-settings.js";
import { chayTienTrinhCon, LoiTienTrinhConBiNgat, urlScriptCon, type TranTienTrinhCon } from "../shared/chay-tien-trinh-con-co-tran.js";
import { xepHangTrichXuat } from "../shared/hang-doi-trich-xuat.js";
import type { LyDoAnhHong } from "../zalo/zalo-message-parser.js";
import type { DuLieuChuanHoa, KetQuaMotTam, TamCanChuanHoa } from "./chuan-hoa-anh-child.js";
import { quyetDinhChuanHoa } from "./quyet-dinh-chuan-hoa-anh.js";

/**
 * Chuẩn hóa các ảnh vừa tải (tin ảnh, ảnh dạng tệp, tấm của chùm) trước khi lưu: ảnh đã nhỏ, đúng
 * định dạng model nhận thì giữ nguyên byte; còn lại giải mã + thu nhỏ về `IMAGE_MAX_EDGE_PX` + JPEG
 * trong TIẾN TRÌNH CON có trần RAM/thời gian, xếp chung hàng đợi một-việc với đọc tài liệu.
 *
 * Gom theo NHÓM để chùm 50 ảnh không phải khởi động 50 tiến trình. Một tấm làm con vượt trần RAM thì
 * cả nhóm mất - chạy lại từng tấm riêng để chỉ đúng tấm đó hỏng.
 */
export type AnhDaChuanHoa =
  | { ok: true; data: Buffer; mediaType: string; rong: number; cao: number }
  | { ok: false; lyDo: LyDoAnhHong };

export type ChayNhomThuNho = (danhSach: TamCanChuanHoa[]) => Promise<KetQuaMotTam[]>;

const SCRIPT = urlScriptCon("./chuan-hoa-anh-child", import.meta.url);
const NHOM_TOI_DA_TAM = 25;
/** Tổng byte một nhóm: IPC chép nguyên buffer sang con, giữ dưới trần RSS của con với dư địa giải mã */
const NHOM_TOI_DA_BYTE = 48 * 1024 * 1024;
const CHAT_LUONG_JPEG = 85;

/**
 * Trần RSS của con giải mã ảnh: cố định 400 MB = mức trần trên đã chốt cho mọi tiến trình con
 * (container 768 MB, bot đo ~120 MB, một con mỗi lúc). Không dùng `EXTRACT_MAX_RSS_MB` (mặc định
 * 320): đo giải mã HEIC thật, bộ giải mã wasm giữ ~110 MB cho ảnh 12 MP và ~220 MB cho 24 MP (iPhone
 * Pro chụp 24 MP mặc định) - cộng nền node + canvas là sát 320.
 */
const TRAN_RSS_GIAI_MA_ANH_MB = 400;

const tranCon = (): TranTienTrinhCon => ({
  hanMs: getTuning("ATTACHMENT_EXTRACT_TIMEOUT_MS"),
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
      tran: tranCon(),
    }),
  );

type Tam = { viTri: number; tam: TamCanChuanHoa };
type KetQuaChay = { viTri: number; kq: KetQuaMotTam } | { viTri: number; loi: LyDoAnhHong };

/** Lỗi của cả lượt chạy con (không phải lỗi từng tấm): vượt RAM = ảnh quá lớn, còn lại = không đọc được */
function lyDoTuLoiCon(err: unknown): LyDoAnhHong {
  return err instanceof LoiTienTrinhConBiNgat && err.lyDo === "vuot-ram" ? "qua-lon" : "khong-doc-duoc";
}

/** Chạy một nhóm; nhóm sập thì chạy lại TỪNG tấm để chỉ đúng tấm độc hỏng */
async function chayMotNhom(nhom: Tam[], chayNhom: ChayNhomThuNho): Promise<KetQuaChay[]> {
  try {
    const kq = await chayNhom(nhom.map((n) => n.tam));
    return nhom.map((n, i) => (kq[i] ? { viTri: n.viTri, kq: kq[i]! } : { viTri: n.viTri, loi: "khong-doc-duoc" as const }));
  } catch (err) {
    if (nhom.length === 1) return [{ viTri: nhom[0]!.viTri, loi: lyDoTuLoiCon(err) }];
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

export async function chuanHoaCacAnh(bufs: Buffer[], chayNhom: ChayNhomThuNho = chayNhomMacDinh): Promise<AnhDaChuanHoa[]> {
  const ra: AnhDaChuanHoa[] = new Array(bufs.length);
  const heic: Tam[] = [];
  const canvas: Tam[] = [];
  const thongSo = { canhDai: getTuning("IMAGE_MAX_EDGE_PX"), tranMegaPixel: getTuning("IMAGE_MAX_MEGAPIXELS") };
  bufs.forEach((buf, viTri) => {
    const qd = quyetDinhChuanHoa(buf, thongSo);
    if (qd.loai === "giu") ra[viTri] = { ok: true, data: buf, mediaType: qd.mediaType, rong: qd.rong, cao: qd.cao };
    else if (qd.loai === "loi") ra[viTri] = { ok: false, lyDo: qd.lyDo };
    else (qd.dinhDang === "heic" ? heic : canvas).push({ viTri, tam: { buf, dinhDang: qd.dinhDang } });
  });

  // HEIC bước 1: MỖI TẤM MỘT CON và không có canvas trong con (giải mã HEIC nặng - xem giaiMaHeicThuNho)
  for (const t of heic) {
    for (const r of await chayMotNhom([t], chayNhom)) {
      if ("loi" in r) ra[r.viTri] = { ok: false, lyDo: r.loi };
      else if (r.kq.ok && "rgba" in r.kq) canvas.push({ viTri: r.viTri, tam: { buf: r.kq.rgba, dinhDang: "rgba", rong: r.kq.rong, cao: r.kq.cao } });
      else ra[r.viTri] = { ok: false, lyDo: r.kq.ok ? "khong-doc-duoc" : r.kq.quaLon ? "qua-lon" : "khong-doc-duoc" };
    }
  }

  // Ảnh canvas giải được + RGBA của HEIC: giải mã/nén thành JPEG theo nhóm
  for (const r of await chayTheoNhom(canvas, chayNhom)) {
    if ("loi" in r) ra[r.viTri] = { ok: false, lyDo: r.loi };
    else if (r.kq.ok && "jpeg" in r.kq) ra[r.viTri] = { ok: true, data: r.kq.jpeg, mediaType: "image/jpeg", rong: r.kq.rong, cao: r.kq.cao };
    else ra[r.viTri] = { ok: false, lyDo: !r.kq.ok && r.kq.quaLon ? "qua-lon" : "khong-doc-duoc" };
  }
  return ra;
}
