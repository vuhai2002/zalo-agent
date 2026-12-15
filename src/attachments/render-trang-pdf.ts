import { renderPageAsImage } from "unpdf";
import { moPdf } from "../knowledge/extract-pdf-text.js";
import { coAnhQuaCo, dungTrangThuNho, moPdfLib } from "./thu-nho-anh-qua-co-trong-pdf.js";

/**
 * Render các trang PDF thành JPEG để model đọc ảnh chép chữ (OCR). CHỈ chạy
 * trong tiến trình con (`pdf-render-child.ts`): maintainer `@napi-rs/canvas`
 * khuyên rõ không dùng trong worker thread, và một crash native ở đây không
 * được phép kéo chết bot.
 *
 * Mỗi lúc một trang, `cleanup()` ngay sau trang đó - ảnh quét 300 dpi giải mã
 * ra ~35 MB RGBA, giữ nhiều trang cùng lúc là chạm trần RSS. Trang có ảnh quá
 * cỡ (scan 600 dpi: pdf.js lên 524 MB) vẽ từ bản đã thu nhỏ ảnh - xem
 * `thu-nho-anh-qua-co-trong-pdf.ts`.
 */

export type AnhTrang = { so: number; jpeg: Uint8Array };

/** Trần điểm ảnh khi render OCR - xem `moPdf`; A4 quét 600 dpi ~35 MP */
const TRAN_ANH_DIEM_RENDER = 64 * 1024 * 1024;

type ThongSoRender = { canhDaiPx: number; chatLuong: number };

/** Vẽ MỘT trang của tài liệu pdf.js đã mở thành JPEG; trang ngoài khoảng thì null */
async function veMotTrang(pdf: Awaited<ReturnType<typeof moPdf>>, so: number, p: ThongSoRender): Promise<Uint8Array | null> {
  if (!Number.isInteger(so) || so < 1 || so > pdf.numPages) return null;
  const page = await pdf.getPage(so);
  try {
    const vp = page.getViewport({ scale: 1 });
    const scale = p.canhDaiPx / Math.max(vp.width, vp.height);
    const jpeg = await renderPageAsImage(pdf, so, {
      canvasImport: () => import("@napi-rs/canvas"),
      scale,
      format: "jpeg",
      quality: p.chatLuong,
    });
    // Không truyền `toDataURL` nên unpdf trả byte, không bao giờ trả chuỗi
    if (typeof jpeg === "string") throw new Error("unpdf trả data URL thay vì byte ảnh");
    return new Uint8Array(jpeg);
  } finally {
    page.cleanup();
  }
}

/**
 * Trang có ảnh quá cỡ -> PDF một trang với ảnh đã thu nhỏ (`thu-nho-anh-qua-co-trong-pdf.ts`). Chạy và
 * BỎ tài liệu pdf-lib TRƯỚC khi mở pdf.js, để hai bộ đọc không cùng giữ cả tệp một lúc.
 */
async function dungCacTrangThayThe(buf: Buffer, soTrang: number[]): Promise<Map<number, Uint8Array>> {
  const thay = new Map<number, Uint8Array>();
  if (!coAnhQuaCo(buf)) return thay;
  const src = await moPdfLib(buf);
  if (!src) return thay;
  for (const so of soTrang) {
    const b = await dungTrangThuNho(src, so);
    if (b) thay.set(so, b);
  }
  return thay;
}

async function moVaVe<T>(buf: Buffer | Uint8Array, viec: (pdf: Awaited<ReturnType<typeof moPdf>>) => Promise<T>): Promise<T> {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  const pdf = await moPdf(b, TRAN_ANH_DIEM_RENDER);
  try {
    return await viec(pdf);
  } finally {
    await pdf.loadingTask.destroy();
  }
}

export async function renderTrangJpeg(buf: Buffer, soTrang: number[], p: ThongSoRender): Promise<AnhTrang[]> {
  const thay = await dungCacTrangThayThe(buf, soTrang);
  const ra = new Map<number, Uint8Array>();
  for (const [so, nho] of thay) {
    const jpeg = await moVaVe(nho, (pdf) => veMotTrang(pdf, 1, p));
    if (jpeg) ra.set(so, jpeg);
  }
  const conLai = soTrang.filter((so) => !thay.has(so));
  if (conLai.length > 0) {
    await moVaVe(buf, async (pdf) => {
      for (const so of conLai) {
        const jpeg = await veMotTrang(pdf, so, p);
        if (jpeg) ra.set(so, jpeg);
      }
    });
  }
  // Giữ đúng thứ tự trang được xin, mỗi trang một lần
  return [...new Set(soTrang)].flatMap((so) => (ra.has(so) ? [{ so, jpeg: ra.get(so)! }] : []));
}
