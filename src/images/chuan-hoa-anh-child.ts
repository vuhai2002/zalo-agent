import { phucVuTienTrinhCon } from "../shared/phuc-vu-tien-trinh-con.js";
import { giaiMaHeicThuNho, LoiAnhQuaLon, nenRgbaThanhJpeg, thuNhoMotAnh, type ThongSoThuNho } from "./giai-ma-thu-nho-anh.js";
import type { DinhDangAnh } from "./quyet-dinh-chuan-hoa-anh.js";

/**
 * Thân TIẾN TRÌNH CON chuẩn hóa ảnh, dựng bởi `chuan-hoa-anh-den.ts`. Nhận MỘT NHÓM tấm (đỡ chi phí
 * khởi động node + canvas cho từng tấm của chùm 50 ảnh), làm tuần tự, lỗi tấm nào trả lỗi tấm đó.
 * Tấm nào làm con vượt trần RAM thì cả con bị giết - bên gọi chạy lại từng tấm riêng để khoanh vùng.
 *
 * Ba loại việc:
 *   - ảnh canvas giải được -> JPEG cỡ đích
 *   - `heic` -> RGBA cỡ đích (KHÔNG nén: nhóm HEIC không được nạp canvas, xem `giaiMaHeicThuNho`)
 *   - `rgba` -> JPEG (bước 2 của HEIC)
 * Chỉ import module THUẦN, không gọi mạng.
 */
export type TamCanChuanHoa =
  | { buf: Buffer; dinhDang: DinhDangAnh }
  | { buf: Buffer; dinhDang: "rgba"; rong: number; cao: number };
export type DuLieuChuanHoa = { danhSach: TamCanChuanHoa[]; thongSo: ThongSoThuNho };
export type KetQuaMotTam =
  | { ok: true; jpeg: Buffer; rong: number; cao: number }
  | { ok: true; rgba: Buffer; rong: number; cao: number }
  | { ok: false; quaLon: boolean };

phucVuTienTrinhCon<DuLieuChuanHoa, KetQuaMotTam[]>(async ({ danhSach, thongSo }) => {
  const ketQua: KetQuaMotTam[] = [];
  for (const tam of danhSach) {
    try {
      // View thay vì Buffer.from(): không nhân đôi ảnh trong RAM của con
      const v = Buffer.from(tam.buf.buffer, tam.buf.byteOffset, tam.buf.byteLength);
      if (tam.dinhDang === "rgba") ketQua.push({ ok: true, ...(await nenRgbaThanhJpeg({ rgba: v, rong: tam.rong, cao: tam.cao }, thongSo.chatLuong)) });
      else if (tam.dinhDang === "heic") ketQua.push({ ok: true, ...(await giaiMaHeicThuNho(v, thongSo)) });
      else ketQua.push({ ok: true, ...(await thuNhoMotAnh(v, thongSo)) });
    } catch (err) {
      ketQua.push({ ok: false, quaLon: err instanceof LoiAnhQuaLon });
    }
  }
  return ketQua;
});
