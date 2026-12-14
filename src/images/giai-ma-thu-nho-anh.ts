import { thuNhoRgba } from "./thu-nho-rgba.js";

/**
 * Giải mã một ảnh rồi thu nhỏ về cạnh dài `canhDai`, nén JPEG. CHỈ chạy trong tiến trình con
 * (`chuan-hoa-anh-child.ts`): giải mã ảnh của người lạ cấp RAM theo rộng x cao x 4 byte, và
 * `@napi-rs/canvas` bị cấm trong worker thread. Không import env, DB, logger.
 *
 * Nạp ảnh bằng `loadImage` (KHÔNG `new Image()`): đo thật, `loadImage` tự xoay theo cờ EXIF
 * (ảnh gốc chụp điện thoại gửi dạng tệp hay mang cờ này), còn gán `Image.src` thì không.
 */
export type ThongSoThuNho = { canhDai: number; chatLuong: number; tranMegaPixel: number };
export type AnhDaThuNho = { jpeg: Buffer; rong: number; cao: number };

/** Kích thước đích giữ tỉ lệ; ảnh đã nhỏ hơn trần thì giữ cỡ (chỉ đổi định dạng) */
export function coDich(rong: number, cao: number, canhDai: number): { rong: number; cao: number } {
  const tiLe = Math.min(1, canhDai / Math.max(rong, cao));
  return { rong: Math.max(1, Math.round(rong * tiLe)), cao: Math.max(1, Math.round(cao * tiLe)) };
}

function quaTran(rong: number, cao: number, t: ThongSoThuNho): boolean {
  return rong * cao > t.tranMegaPixel * 1_000_000;
}

export class LoiAnhQuaLon extends Error {
  constructor(rong: number, cao: number) {
    super(`Ảnh ${rong}x${cao} vượt trần điểm ảnh`);
    this.name = "LoiAnhQuaLon";
  }
}

/** Ảnh đã thu nhỏ nhưng CHƯA nén: RGBA thô cỡ đích (bước 1 của HEIC), chờ bước nén JPEG */
export type AnhRgbaNho = { rgba: Buffer; rong: number; cao: number };

/**
 * Bước 1 của HEIC: giải mã + thu nhỏ thẳng trên mảng RGBA. CỐ Ý không nạp canvas: riêng việc nạp
 * `@napi-rs/canvas` đã ~109 MB, cộng bộ giải mã wasm của libheif (ảnh 24 MP của iPhone Pro) là vượt
 * trần RAM của con - nên phần nén JPEG để một tiến trình con KHÁC làm (`nenRgbaThanhJpeg`).
 */
export async function giaiMaHeicThuNho(buf: Buffer, t: ThongSoThuNho): Promise<AnhRgbaNho> {
  // `all()` đọc rộng/cao TRƯỚC khi giải mã điểm ảnh - chặn bom kích thước trước khi cấp RAM
  const { default: decode } = await import("heic-decode");
  const ds = await decode.all({ buffer: buf });
  let anh: { width: number; height: number; data: Uint8ClampedArray };
  try {
    const dau = ds[0];
    if (!dau) throw new Error("Tệp HEIC không có ảnh");
    if (quaTran(dau.width, dau.height, t)) throw new LoiAnhQuaLon(dau.width, dau.height);
    anh = await dau.decode();
  } finally {
    ds.dispose();
  }
  const dich = coDich(anh.width, anh.height, t.canhDai);
  const nho = thuNhoRgba(anh.data, anh.width, anh.height, dich.rong, dich.cao);
  return { rgba: Buffer.from(nho.buffer, nho.byteOffset, nho.byteLength), rong: dich.rong, cao: dich.cao };
}

/** Bước 2 của HEIC: RGBA đã thu nhỏ -> JPEG */
export async function nenRgbaThanhJpeg(a: AnhRgbaNho, chatLuong: number): Promise<AnhDaThuNho> {
  const { createCanvas, ImageData } = await import("@napi-rs/canvas");
  const canvas = createCanvas(a.rong, a.cao);
  const du = new Uint8ClampedArray(a.rgba.buffer, a.rgba.byteOffset, a.rgba.byteLength);
  canvas.getContext("2d").putImageData(new ImageData(du, a.rong, a.cao), 0, 0);
  return { jpeg: await canvas.encode("jpeg", chatLuong), rong: a.rong, cao: a.cao };
}

/** Ảnh canvas giải được (jpeg/png/webp/gif/avif): giải mã + thu nhỏ + JPEG trong một bước */
export async function thuNhoMotAnh(buf: Buffer, t: ThongSoThuNho): Promise<AnhDaThuNho> {
  const { createCanvas, loadImage } = await import("@napi-rs/canvas");
  const anh = await loadImage(buf);
  if (quaTran(anh.width, anh.height, t)) throw new LoiAnhQuaLon(anh.width, anh.height);
  const dich = coDich(anh.width, anh.height, t.canhDai);
  const canvas = createCanvas(dich.rong, dich.cao);
  const g = canvas.getContext("2d");
  // Nền trắng: PNG/WebP trong suốt nén JPEG thì phần trong suốt thành đen, chữ đen trên đó mất hút
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, dich.rong, dich.cao);
  g.imageSmoothingQuality = "high";
  g.drawImage(anh, 0, 0, dich.rong, dich.cao);
  return { jpeg: await canvas.encode("jpeg", t.chatLuong), rong: dich.rong, cao: dich.cao };
}
