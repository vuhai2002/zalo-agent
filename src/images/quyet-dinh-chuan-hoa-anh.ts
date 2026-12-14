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
    // Hộp ftyp: brand chính (byte 8-12) + các brand tương thích (byte 16 tới hết hộp). avif giải bằng
    // canvas, heic bằng libheif (CHỈ các brand heic-decode nhận - heim/heis nó từ chối). Brand chính
    // chung chung "mif1"/"msf1" thì xem brand tương thích để biết là AVIF hay HEIC.
    const brand = buf.toString("latin1", 8, 12);
    const hetHop = Math.min(buf.readUInt32BE(0), buf.length, 256);
    const tuongThich: string[] = [];
    for (let i = 16; i + 4 <= hetHop; i += 4) tuongThich.push(buf.toString("latin1", i, i + 4));
    if (brand === "avif" || brand === "avis") return "avif";
    if (["heic", "heix", "hevc", "hevx"].includes(brand)) return "heic";
    if (brand === "mif1" || brand === "msf1") return tuongThich.some((b) => b === "avif" || b === "avis") ? "avif" : "heic";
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
 * MỌI ảnh đều được giải mã lại thành JPEG trong tiến trình con, kể cả ảnh đã nhỏ: byte rác mang đầu
 * JPEG/PNG hợp lệ (cỡ giả qua byte đệm) mà gửi thẳng cho model thì provider trả 4xx, bot đánh dấu
 * model "không đọc được ảnh" 10 phút cho MỌI account (`markModelNoVision`) - một tin của người lạ là
 * đủ làm mù bot. Giải mã lại thì ảnh hỏng chết ở đây, và byte gửi đi luôn là JPEG do chính bot nén.
 */
export type QuyetDinhChuanHoa = { loai: "thu-nho"; dinhDang: DinhDangAnh } | { loai: "loi"; lyDo: LyDoAnhHong };

export function quyetDinhChuanHoa(buf: Buffer, t: ThongSoChuanHoa): QuyetDinhChuanHoa {
  const dinhDang = nhanDienDinhDangAnh(buf);
  if (!dinhDang) return { loai: "loi", lyDo: "khong-phai-anh" };
  // tif: canvas không giải được, hiếm (archive 11/1.462 ảnh dạng tệp) - nói rõ thay vì đoán
  if (dinhDang === "tiff") return { loai: "loi", lyDo: "dinh-dang-chua-ho-tro" };
  const co = readImageSize(buf);
  if (co && co.width * co.height > t.tranMegaPixel * 1_000_000) return { loai: "loi", lyDo: "qua-lon" };
  return { loai: "thu-nho", dinhDang };
}
