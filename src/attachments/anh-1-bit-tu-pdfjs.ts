import { getResolvedPDFJS } from "unpdf";
import { moPdf } from "../knowledge/extract-pdf-text.js";

/**
 * Lấy dữ liệu ảnh 1 BIT pdf.js đã giải mã (CCITT, JBIG2, Flate 1 bit...) của trang 1 trong một PDF NHỎ
 * (PDF một trang do `thu-nho-anh-qua-co-trong-pdf.ts` dựng, ảnh màu quá cỡ đã được thay trước - vì
 * `getOperatorList` giải mã MỌI ảnh trên trang). Chỉ lấy `kind: 1` (GRAYSCALE_1BPP, bit 1 = trắng).
 * Chạy trong tiến trình con render.
 */

export type Anh1Bit = { rong: number; cao: number; data: Uint8Array };

/**
 * Trần điểm ảnh 1 bit: dữ liệu đã giải mã chỉ rộng x cao / 8 byte (1200 dpi A4 = 17 MB). Cũng là
 * `maxImageSize` khi mở pdf.js ở đây - để mặc định (trần của bước đọc chữ) thì pdf.js lặng lẽ BỎ ảnh.
 */
export const TRAN_DIEM_1_BIT = 200_000_000;

/** `kind` của pdf.js cho ảnh 1 bit xám đóng gói (ImageKind.GRAYSCALE_1BPP) */
const GRAYSCALE_1BPP = 1;

export async function layAnh1BitTuPdfJs(pdfMotTrang: Uint8Array): Promise<Anh1Bit[]> {
  const { OPS } = await getResolvedPDFJS();
  const pdf = await moPdf(Buffer.from(pdfMotTrang.buffer, pdfMotTrang.byteOffset, pdfMotTrang.byteLength), TRAN_DIEM_1_BIT);
  try {
    const page = await pdf.getPage(1);
    try {
      const ops = await page.getOperatorList();
      const ra: Anh1Bit[] = [];
      for (let i = 0; i < ops.fnArray.length; i++) {
        if (ops.fnArray[i] !== OPS.paintImageXObject) continue;
        const id = ops.argsArray[i]?.[0];
        if (typeof id !== "string") continue;
        const kho = id.startsWith("g_") ? page.commonObjs : page.objs;
        const obj = (await new Promise((r) => kho.get(id, r))) as { width?: number; height?: number; kind?: number; data?: Uint8Array } | null;
        if (obj?.kind === GRAYSCALE_1BPP && obj.data && obj.width && obj.height) {
          ra.push({ rong: obj.width, cao: obj.height, data: obj.data });
        }
      }
      return ra;
    } finally {
      page.cleanup();
    }
  } finally {
    await pdf.loadingTask.destroy();
  }
}
