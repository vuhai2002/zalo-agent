import { readImageSize } from "../zalo/zalo-image-variant.js";
import type { LyDoAnhHong } from "../zalo/zalo-message-parser.js";

/**
 * Ảnh nhận được (tin ảnh, ảnh dạng tệp, tấm của chùm) có cần thu nhỏ / đổi định dạng trước khi lưu
 * không. THUẦN: chỉ đọc byte đầu, không giải mã - phần giải mã chạy trong tiến trình con
 * (`chuan-hoa-anh-child.ts`).
 *
 * Vì sao phải thu nhỏ (đo qua router, ảnh dọc 3:4): token tăng theo số điểm ảnh, KHÔNG có trần -
 * 1536px 2.074 token, 2048px 3.687, 3072px 8.295 (~850 điểm ảnh/token). 46/98 ảnh gần nhất trên prod
 * có cạnh dài > 2000px, nên chùm 50 ảnh để nguyên cỡ là tràn cửa sổ. Ảnh lưu đúng MỘT bản đã chuẩn
 * hóa nên lượt sau gửi lại cùng byte - điều kiện để trúng cache tiền tố của router.
 */
export type DinhDangAnh = "jpeg" | "png" | "webp" | "gif" | "heic" | "avif" | "tiff";

/** Nhận định dạng bằng BYTE - đuôi tệp và content-type đều do client người gửi tự khai */
export function nhanDienDinhDangAnh(buf: Buffer): DinhDangAnh | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg";
  if (buf.readUInt32BE(0) === 0x89504e47) return "png";
  if (buf.toString("latin1", 0, 4) === "GIF8") return "gif";
  if (buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP") return "webp";
  const tiff = buf.toString("latin1", 0, 4);
  if (tiff === "II*\0" || tiff === "MM\0*") return "tiff";
  if (buf.toString("latin1", 4, 8) === "ftyp") {
    // Hộp ftyp của HEIF: brand chính ở byte 8-12 (cùng bảng brand heic-decode dùng). avif tách riêng
    // vì giải bằng canvas, không bằng libheif.
    const brand = buf.toString("latin1", 8, 12);
    if (brand === "avif" || brand === "avis") return "avif";
    if (["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"].includes(brand)) return "heic";
  }
  return null;
}

export type ThongSoChuanHoa = {
  /** Cạnh dài tối đa sau khi lưu (`IMAGE_MAX_EDGE_PX`) */
  canhDai: number;
  /** Trần số điểm ảnh được phép GIẢI MÃ (megapixel) - chặn bom kích thước trước khi chạm RAM */
  tranMegaPixel: number;
};

/**
 * Ảnh đã nhỏ mà nặng byte (PNG chụp màn hình vài MB) vẫn nén lại: token không đổi nhưng request chở
 * cả chùm 50 ảnh thì byte cộng dồn. Ngưỡng tự đặt; JPEG 1536px q85 đo được ~110-380 KB.
 */
const NGUONG_BYTE_NEN_LAI = 1_500_000;

export type QuyetDinhChuanHoa =
  | { loai: "giu"; mediaType: string; rong: number; cao: number }
  | { loai: "thu-nho"; dinhDang: DinhDangAnh }
  | { loai: "loi"; lyDo: LyDoAnhHong };

const MEDIA_GIU_NGUYEN: Partial<Record<DinhDangAnh, string>> = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };

export function quyetDinhChuanHoa(buf: Buffer, t: ThongSoChuanHoa): QuyetDinhChuanHoa {
  const dinhDang = nhanDienDinhDangAnh(buf);
  if (!dinhDang) return { loai: "loi", lyDo: "khong-phai-anh" };
  // tif: canvas không giải được, hiếm (archive 11/1.462 ảnh dạng tệp) - nói rõ thay vì đoán
  if (dinhDang === "tiff") return { loai: "loi", lyDo: "dinh-dang-chua-ho-tro" };
  const co = readImageSize(buf);
  if (co && co.width * co.height > t.tranMegaPixel * 1_000_000) return { loai: "loi", lyDo: "qua-lon" };
  const media = MEDIA_GIU_NGUYEN[dinhDang];
  if (media && co && co.width > 0 && co.height > 0 && Math.max(co.width, co.height) <= t.canhDai && buf.length <= NGUONG_BYTE_NEN_LAI) {
    return { loai: "giu", mediaType: media, rong: co.width, cao: co.height };
  }
  // Còn lại (quá cỡ, không đọc được cỡ, gif có thể động, heic/avif model không nhận) -> giải mã lại
  return { loai: "thu-nho", dinhDang };
}
