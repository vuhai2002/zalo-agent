import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream } from "pdf-lib";
import { layAnh1BitTuPdfJs, TRAN_DIEM_1_BIT, type Anh1Bit } from "./anh-1-bit-tu-pdfjs.js";
import { coDichThuNho, rgbaThanhJpeg, thuNhoFlatePdf, thuNhoJpegPdf, type AnhPdfDaThuNho } from "./giai-ma-anh-pdf-thu-nho.js";
import { thuNho1Bit } from "./thu-nho-anh-1-bit-pdf.js";

/**
 * Trang có ảnh QUÁ CỠ (scan 600 dpi...) -> dựng một PDF MỘT TRANG giống hệt, chỉ thay các ảnh quá cỡ
 * bằng bản đã thu nhỏ, để pdf.js vẽ trang đó với RAM bình thường. CHỈ chạy trong tiến trình con render.
 *
 * Vì sao thay ảnh rồi để pdf.js vẽ, không tự vẽ ảnh ra: pdf.js vẫn lo đúng hình học (xoay trang, ma trận
 * vẽ ảnh, lật), chữ vector và mọi thứ khác trên trang - mình chỉ đổi ĐÚNG phần làm nổ RAM.
 *
 * `pdf-lib` chép byte của mọi stream khi đọc (`ByteStream.slice`), tức thêm ~1 lần cỡ tệp - nên chỉ mở
 * khi bước dò rẻ trên byte thô (`coAnhQuaCo`) thấy có ảnh vượt ngưỡng. Tệp thường đi đường cũ y nguyên.
 */

/** Ảnh trên mức này thì thu nhỏ trước khi pdf.js vẽ. Scan 300 dpi A4 = 8,7 MP, pdf.js vẽ ổn (đo: ~200 MB) */
export const TRAN_DIEM_ANH_PDFJS = 16_000_000;
/** Cạnh dài ảnh sau thu nhỏ: trang OCR render ở cạnh dài 2000 px (`trich-xuat-tep.ts`), to hơn là thừa */
const CANH_DAI_THU_NHO = 2048;
/** Trần điểm ảnh mình tự giải mã (JPEG qua Skia = 4 byte/điểm): 60 MP ~ 240 MB, trên nữa thì để nguyên */
const TRAN_DIEM_TU_GIAI_MA = 60_000_000;
/** Form XObject lồng nhau: đi tối đa chừng này tầng */
const TRAN_TANG_FORM = 4;

const tenLoc = (v: unknown): string | null => (v instanceof PDFName ? v.decodeText() : null);

/**
 * Dò rẻ trên byte thô: có từ điển ảnh nào khai `/Width x /Height` vượt `tranDiem` không. Không chép tệp
 * (Buffer.indexOf). Stream không nằm được trong object stream nên từ điển ảnh luôn ở dạng chữ trong tệp.
 * Sai về phía "có" chỉ tốn công mở pdf-lib; sai về phía "không" (Width là tham chiếu gián tiếp) thì đi
 * đường cũ như trước khi có bộ này.
 */
export function coAnhQuaCo(buf: Buffer, tranDiem = TRAN_DIEM_ANH_PDFJS): boolean {
  for (let i = buf.indexOf("/Image"); i !== -1; i = buf.indexOf("/Image", i + 6)) {
    const sau = buf[i + 6];
    // "/ImageB", "/ImageC", "/ImageI" của ProcSet không phải ảnh
    if (sau !== undefined && /[A-Za-z0-9]/.test(String.fromCharCode(sau))) continue;
    const cua = buf.toString("latin1", Math.max(0, i - 800), Math.min(buf.length, i + 800));
    const w = /\/Width\s+(\d+)/.exec(cua);
    const h = /\/Height\s+(\d+)/.exec(cua);
    if (w && h && Number(w[1]) * Number(h[1]) > tranDiem) return true;
  }
  return false;
}

function soKenh(cs: unknown): 1 | 3 | null {
  const ten = tenLoc(cs);
  if (ten === "DeviceGray" || ten === "CalGray") return 1;
  if (ten === "DeviceRGB" || ten === "CalRGB") return 3;
  if (cs instanceof PDFArray && tenLoc(cs.lookup(0)) === "ICCBased") {
    const n = (cs.lookup(1) as PDFStream | undefined)?.dict.lookup(PDFName.of("N"));
    const so = n instanceof PDFNumber ? n.asNumber() : 0;
    return so === 1 ? 1 : so === 3 ? 3 : null;
  }
  return null;
}

/**
 * Thu nhỏ một ảnh nếu nó quá cỡ VÀ thuộc loại mình giải mã được; `"cho-1-bit"` = ảnh 1 bit (CCITT, JBIG2,
 * Flate 1 bit) để pdf.js giải mã rồi mới thu nhỏ (`anh-1-bit-tu-pdfjs.ts`); null = để pdf.js vẽ như cũ.
 */
async function thuNhoNeuQuaCo(anh: PDFRawStream): Promise<AnhPdfDaThuNho | "cho-1-bit" | null> {
  const d = anh.dict;
  const so = (k: string) => {
    const v = d.lookup(PDFName.of(k));
    return v instanceof PDFNumber ? v.asNumber() : 0;
  };
  const rong = so("Width");
  const cao = so("Height");
  if (rong * cao <= TRAN_DIEM_ANH_PDFJS) return null;
  // Đảo màu (/Decode) và ảnh mặt nạ: giải mã kiểu này sẽ ra sai màu - để pdf.js lo
  if (d.has(PDFName.of("Decode")) || d.lookup(PDFName.of("ImageMask"))?.toString() === "true") return null;

  let boLoc = d.lookup(PDFName.of("Filter"));
  let thamSo = d.lookup(PDFName.of("DecodeParms"));
  if (boLoc instanceof PDFArray) {
    if (boLoc.size() !== 1) return null;
    boLoc = boLoc.lookup(0);
    thamSo = thamSo instanceof PDFArray ? thamSo.lookup(0) : thamSo;
  }
  const loc = tenLoc(boLoc);
  if (so("BitsPerComponent") === 1 || loc === "CCITTFaxDecode" || loc === "JBIG2Decode") {
    return rong * cao <= TRAN_DIEM_1_BIT ? "cho-1-bit" : null;
  }
  if (rong * cao > TRAN_DIEM_TU_GIAI_MA) return null;
  // Trước khi cấp vài trăm MB cho một ảnh: thu rác TRƯỚC (bản chép IPC của cả tệp, ảnh trang trước...).
  // `gc` chỉ có khi tiến trình con chạy với --expose-gc (`chay-tien-trinh-con-co-tran.ts`)
  (globalThis as { gc?: () => void }).gc?.();
  if (loc === "DCTDecode") return thuNhoJpegPdf(anh.contents, CANH_DAI_THU_NHO);
  if (loc !== "FlateDecode" || so("BitsPerComponent") !== 8) return null;

  const kenh = soKenh(d.lookup(PDFName.of("ColorSpace")));
  if (!kenh) return null;
  const ts = thamSo instanceof PDFDict ? thamSo : undefined;
  const pred = ts?.lookup(PDFName.of("Predictor"));
  const p = pred instanceof PDFNumber ? pred.asNumber() : 1;
  // Bộ lọc TIFF (2) hiếm gặp; PNG (>= 10) thì cột/kênh phải khớp ảnh, không thì đọc lệch hàng
  if (p !== 1 && p < 10) return null;
  if (p >= 10) {
    const cot = ts?.lookup(PDFName.of("Columns"));
    const mau = ts?.lookup(PDFName.of("Colors"));
    if ((cot instanceof PDFNumber ? cot.asNumber() : 1) !== rong) return null;
    if ((mau instanceof PDFNumber ? mau.asNumber() : 1) !== kenh) return null;
  }
  return thuNhoFlatePdf(anh.contents, { rong, cao, soKenh: kenh, pngPredictor: p >= 10 }, CANH_DAI_THU_NHO);
}

/** Đi qua các XObject của một bộ Resources (và Form lồng nhau), thay ảnh quá cỡ tại chỗ trong `dst` */
type Cho1Bit = { xo: PDFDict; ten: PDFName; ref: PDFRef; rong: number; cao: number };

async function thayAnh(dst: PDFDocument, c: { xo: PDFDict; ten: PDFName; ref: PDFRef }, jpeg: Buffer, daThay: Map<string, PDFRef>): Promise<void> {
  const moi = await dst.embedJpg(jpeg);
  c.xo.set(c.ten, moi.ref);
  daThay.set(c.ref.toString(), moi.ref);
  // Bỏ stream ảnh gốc khỏi tệp mới: pdf-lib ghi MỌI object trong context, kể cả không ai trỏ tới
  dst.context.delete(c.ref);
}

async function thayTrongResources(
  dst: PDFDocument,
  res: PDFDict | undefined,
  daThay: Map<string, PDFRef>,
  cho1Bit: Cho1Bit[],
  tang: number,
): Promise<void> {
  const xo = res?.lookup(PDFName.of("XObject"));
  if (!(xo instanceof PDFDict) || tang > TRAN_TANG_FORM) return;
  for (const [ten, giaTri] of xo.entries()) {
    if (!(giaTri instanceof PDFRef)) continue;
    const cu = daThay.get(giaTri.toString());
    if (cu) {
      xo.set(ten, cu);
      continue;
    }
    const obj = dst.context.lookup(giaTri);
    if (!(obj instanceof PDFRawStream)) continue;
    const loai = tenLoc(obj.dict.lookup(PDFName.of("Subtype")));
    if (loai === "Form") {
      const r = obj.dict.lookup(PDFName.of("Resources"));
      await thayTrongResources(dst, r instanceof PDFDict ? r : undefined, daThay, cho1Bit, tang + 1);
      continue;
    }
    if (loai !== "Image") continue;
    const nho = await thuNhoNeuQuaCo(obj);
    if (nho === "cho-1-bit") {
      const so = (k: string) => (obj.dict.lookup(PDFName.of(k)) as PDFNumber).asNumber();
      cho1Bit.push({ xo, ten, ref: giaTri, rong: so("Width"), cao: so("Height") });
    } else if (nho) await thayAnh(dst, { xo, ten, ref: giaTri }, nho.jpeg, daThay);
  }
}

/**
 * Truyền đúng `Buffer` của Node (KHÔNG đổi sang Uint8Array): pdf-lib cắt stream bằng `.slice()`, mà
 * `Buffer.slice` là VIEW còn `Uint8Array.slice` là bản chép - đổi kiểu là thêm cả cỡ tệp vào RAM.
 */
export async function moPdfLib(buf: Buffer): Promise<PDFDocument | null> {
  try {
    const doc = await PDFDocument.load(buf, { ignoreEncryption: true, updateMetadata: false, throwOnInvalidObject: false });
    // Tệp mã hóa: pdf-lib không giải mã stream nên byte ảnh là rác - để pdf.js (có giải mã) lo
    return doc.isEncrypted ? null : doc;
  } catch {
    return null;
  }
}

/**
 * PDF một trang (trang `so`, đếm từ 1) với ảnh quá cỡ đã thu nhỏ; null = trang không có gì để thay.
 * Ảnh 1 bit: lưu bản tạm (ảnh màu đã thay - `getOperatorList` giải mã MỌI ảnh trên trang), cho pdf.js giải
 * mã ra 1 bit, khớp theo rộng x cao rồi thay.
 */
export async function dungTrangThuNho(
  src: PDFDocument,
  so: number,
  lay1Bit: (pdfMotTrang: Uint8Array) => Promise<Anh1Bit[]> = layAnh1BitTuPdfJs,
): Promise<Uint8Array | null> {
  if (!Number.isInteger(so) || so < 1 || so > src.getPageCount()) return null;
  try {
    const dst = await PDFDocument.create({ updateMetadata: false });
    const [trang] = await dst.copyPages(src, [so - 1]);
    dst.addPage(trang!);
    const daThay = new Map<string, PDFRef>();
    const cho1Bit: Cho1Bit[] = [];
    await thayTrongResources(dst, trang!.node.Resources(), daThay, cho1Bit, 0);
    if (cho1Bit.length > 0) {
      const ds = await lay1Bit(await dst.save({ useObjectStreams: false, updateFieldAppearances: false }));
      for (const c of cho1Bit) {
        const cu = daThay.get(c.ref.toString());
        if (cu) {
          c.xo.set(c.ten, cu);
          continue;
        }
        const i = ds.findIndex((a) => a.rong === c.rong && a.cao === c.cao);
        if (i < 0) continue;
        const a = ds.splice(i, 1)[0]!;
        const dich = coDichThuNho(a.rong, a.cao, CANH_DAI_THU_NHO);
        await thayAnh(dst, c, await rgbaThanhJpeg(thuNho1Bit(a.data, a.rong, a.cao, dich), dich.rong, dich.cao), daThay);
      }
    }
    if (daThay.size === 0) return null;
    return await dst.save({ useObjectStreams: false, updateFieldAppearances: false });
  } catch {
    return null;
  }
}
