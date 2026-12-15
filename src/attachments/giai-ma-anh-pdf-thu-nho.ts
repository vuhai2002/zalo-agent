import zlib from "node:zlib";

/**
 * Giải mã MỘT ảnh lấy ra từ PDF rồi thu nhỏ về cạnh dài `canhDai`, nén JPEG. CHỈ chạy trong tiến trình
 * con render (`pdf-render-child.ts`). Module thuần: không env, DB, logger.
 *
 * Vì sao không để pdf.js tự vẽ ảnh lớn: pdf.js giải mã ảnh bằng JS ở cỡ GỐC rồi chép thêm hai bản
 * (khối hệ số + RGBA + canvas trung gian). Đo trên image prod: một trang scan 600 dpi (35 MP) màu hay
 * xám đều đẩy tiến trình render lên 524-530 MB, vượt trần RSS 320 MB - tiến trình bị giết, trang
 * không đọc được. Ở đây:
 *   - JPEG: Skia giải mã (một bản RGBA) rồi vẽ thu nhỏ.
 *   - Flate 8 bit xám/màu: giải nén THEO LUỒNG, gộp từng hàng vào ảnh đích - ảnh gốc không bao giờ
 *     nằm trọn trong RAM.
 * Loại khác (CCITT, JBIG2, JPEG2000, bảng màu, CMYK thô...) trả null - pdf.js vẽ như cũ.
 */

export type AnhPdfDaThuNho = { jpeg: Buffer; rong: number; cao: number };

const CHAT_LUONG_JPEG = 90;

export function coDichThuNho(rong: number, cao: number, canhDai: number): { rong: number; cao: number } {
  const tiLe = Math.min(1, canhDai / Math.max(rong, cao));
  return { rong: Math.max(1, Math.round(rong * tiLe)), cao: Math.max(1, Math.round(cao * tiLe)) };
}

export async function rgbaThanhJpeg(rgba: Uint8ClampedArray, rong: number, cao: number): Promise<Buffer> {
  const { createCanvas, ImageData } = await import("@napi-rs/canvas");
  const canvas = createCanvas(rong, cao);
  canvas.getContext("2d").putImageData(new ImageData(rgba, rong, cao), 0, 0);
  return canvas.toBuffer("image/jpeg", CHAT_LUONG_JPEG);
}

/**
 * JPEG (DCTDecode) -> JPEG thu nhỏ. Kích thước đã kiểm từ từ điển ảnh TRƯỚC khi gọi (chặn bom điểm ảnh).
 *
 * Ảnh to hơn 2 lần đích thì thu HAI bước: bước một lấy mẫu 1/2 KHÔNG làm mượt rồi gỡ ngay ảnh gốc, bước
 * hai mới làm mượt từ bản nửa cỡ. Đo trên image prod, ảnh 35 MP: vẽ có làm mượt thẳng từ ảnh gốc tốn
 * thêm ~78 MB (Skia dựng bản phụ để lọc) - 280 MB so với 224 MB khi không làm mượt. Chỉ ảnh trên
 * `TRAN_DIEM_ANH_PDFJS` (>= ~410 dpi A4) tới đây, nên bản nửa cỡ vẫn >= ~200 dpi, nét chữ còn 2-3 px.
 */
export async function thuNhoJpegPdf(raw: Uint8Array, canhDai: number): Promise<AnhPdfDaThuNho | null> {
  const { createCanvas, loadImage } = await import("@napi-rs/canvas");
  let anh: Awaited<ReturnType<typeof loadImage>> | undefined;
  try {
    anh = await loadImage(Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength));
    const dich = coDichThuNho(anh.width, anh.height, canhDai);
    let nguon: Awaited<ReturnType<typeof loadImage>> | import("@napi-rs/canvas").Canvas = anh;
    if (Math.max(anh.width, anh.height) > 2 * canhDai) {
      const nua = createCanvas(Math.ceil(anh.width / 2), Math.ceil(anh.height / 2));
      const nc = nua.getContext("2d");
      nc.imageSmoothingEnabled = false;
      nc.drawImage(anh, 0, 0, nua.width, nua.height);
      anh.src = Buffer.alloc(0);
      nguon = nua;
    }
    const canvas = createCanvas(dich.rong, dich.cao);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, dich.rong, dich.cao);
    ctx.drawImage(nguon, 0, 0, dich.rong, dich.cao);
    return { jpeg: canvas.toBuffer("image/jpeg", CHAT_LUONG_JPEG), ...dich };
  } catch {
    return null;
  } finally {
    // Skia GIỮ bản đã giải mã tới khi gỡ `src` - gọi GC cũng không thu. Đo trên image prod: 8 lần giải
    // mã ảnh 35 MP liên tiếp, không gỡ thì RSS 600 MB, gỡ thì về lại mức nền 268 MB
    if (anh) anh.src = Buffer.alloc(0);
  }
}

export type ThongSoFlate = { rong: number; cao: number; soKenh: 1 | 3; pngPredictor: boolean };

/** Bỏ bộ lọc PNG của một hàng (kiểu 0-4), tại chỗ. `bpp` = số byte một điểm ảnh */
function boLocPng(kieu: number, hang: Uint8Array, truoc: Uint8Array, bpp: number): boolean {
  const n = hang.length;
  switch (kieu) {
    case 0:
      return true;
    case 1:
      for (let i = bpp; i < n; i++) hang[i] = (hang[i]! + hang[i - bpp]!) & 255;
      return true;
    case 2:
      for (let i = 0; i < n; i++) hang[i] = (hang[i]! + truoc[i]!) & 255;
      return true;
    case 3:
      for (let i = 0; i < n; i++) hang[i] = (hang[i]! + (((i >= bpp ? hang[i - bpp]! : 0) + truoc[i]!) >> 1)) & 255;
      return true;
    case 4:
      for (let i = 0; i < n; i++) {
        const a = i >= bpp ? hang[i - bpp]! : 0;
        const b = truoc[i]!;
        const c = i >= bpp ? truoc[i - bpp]! : 0;
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        hang[i] = (hang[i]! + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      }
      return true;
    default:
      return false;
  }
}

/**
 * Flate 8 bit (xám hoặc RGB, có hoặc không bộ lọc PNG) -> JPEG thu nhỏ, giải nén THEO LUỒNG: mỗi hàng
 * nguồn cộng dồn vào hàng đích tương ứng rồi bỏ. Dữ liệu dư sau hàng cuối bị bỏ và luồng dừng (chặn
 * bom nén); thiếu hàng thì phần còn lại để trắng, như pdf.js vẽ ảnh cụt.
 */
export async function thuNhoFlatePdf(raw: Uint8Array, t: ThongSoFlate, canhDai: number): Promise<AnhPdfDaThuNho | null> {
  const dich = coDichThuNho(t.rong, t.cao, canhDai);
  const dongByte = t.rong * t.soKenh;
  const dongVao = dongByte + (t.pngPredictor ? 1 : 0);
  const cot = new Uint32Array(t.rong);
  const demCot = new Uint32Array(dich.rong);
  for (let x = 0; x < t.rong; x++) {
    const tx = Math.min(dich.rong - 1, Math.floor((x * dich.rong) / t.rong));
    cot[x] = tx;
    demCot[tx]!++;
  }
  const tong = new Float64Array(dich.rong * t.soKenh);
  const rgba = new Uint8ClampedArray(dich.rong * dich.cao * 4).fill(255);
  let hangDichDangGom = 0;
  let soHangGom = 0;

  const xaHang = () => {
    if (soHangGom === 0) return;
    const goc = hangDichDangGom * dich.rong * 4;
    for (let tx = 0; tx < dich.rong; tx++) {
      const chia = demCot[tx]! * soHangGom;
      for (let k = 0; k < 3; k++) rgba[goc + tx * 4 + k] = tong[tx * t.soKenh + (t.soKenh === 1 ? 0 : k)]! / chia;
    }
    tong.fill(0);
    soHangGom = 0;
  };

  // Hai bộ đệm dùng lại suốt ảnh: hàng đang đọc (kèm byte bộ lọc PNG) và hàng trước đã giải
  const hang = new Uint8Array(dongVao);
  const truoc = new Uint8Array(dongByte);
  let viTri = 0;
  let y = 0;
  let hong = false;

  const xuLyHang = () => {
    const data = t.pngPredictor ? hang.subarray(1) : hang;
    if (t.pngPredictor) {
      if (!boLocPng(hang[0]!, data, truoc, t.soKenh)) {
        hong = true;
        return;
      }
      truoc.set(data);
    }
    const ty = Math.min(dich.cao - 1, Math.floor((y * dich.cao) / t.cao));
    if (ty !== hangDichDangGom) {
      xaHang();
      hangDichDangGom = ty;
    }
    for (let x = 0; x < t.rong; x++) {
      const o = cot[x]! * t.soKenh;
      for (let k = 0; k < t.soKenh; k++) tong[o + k] += data[x * t.soKenh + k]!;
    }
    soHangGom++;
    y++;
  };

  return new Promise((resolve) => {
    const inflate = zlib.createInflate();
    let daKetThuc = false;
    const ketThuc = (coAnh: boolean) => {
      if (daKetThuc) return;
      daKetThuc = true;
      inflate.removeAllListeners("data");
      inflate.destroy();
      if (!coAnh) return resolve(null);
      xaHang();
      rgbaThanhJpeg(rgba, dich.rong, dich.cao).then(
        (jpeg) => resolve({ jpeg, ...dich }),
        () => resolve(null),
      );
    };
    inflate.on("data", (manh: Buffer) => {
      for (let i = 0; i < manh.length && y < t.cao && !hong; ) {
        const lay = Math.min(dongVao - viTri, manh.length - i);
        hang.set(manh.subarray(i, i + lay), viTri);
        viTri += lay;
        i += lay;
        if (viTri === dongVao) {
          xuLyHang();
          viTri = 0;
        }
      }
      if (hong) ketThuc(false);
      // Đủ hàng thì dừng luôn: phần dư (nếu có) là rác hoặc bom nén, không giải tiếp
      else if (y >= t.cao) ketThuc(true);
    });
    // Luồng hỏng giữa chừng: đã có hàng thì vẽ phần đọc được (như pdf.js), chưa có gì thì bỏ
    inflate.on("error", () => ketThuc(y > 0));
    inflate.on("end", () => ketThuc(y > 0));
    inflate.end(Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength));
  });
}
