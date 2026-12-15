import assert from "node:assert/strict";
import zlib from "node:zlib";
import { describe, it } from "node:test";
import { PDFDocument, PDFName, PDFNumber, PDFRawStream, degrees } from "pdf-lib";
import { coAnhQuaCo, dungTrangThuNho, moPdfLib, TRAN_DIEM_ANH_PDFJS } from "./thu-nho-anh-qua-co-trong-pdf.js";
import { renderTrangJpeg } from "./render-trang-pdf.js";

/**
 * Ảnh quá cỡ trong PDF (scan 600 dpi) phải được thu nhỏ TRƯỚC khi pdf.js vẽ: pdf.js tự giải mã ở cỡ gốc
 * và lên 524 MB cho một trang (đo trên image prod), vượt trần RSS 320 MB. Ảnh dựng trong test: nửa TRÁI
 * đen, nửa PHẢI trắng - kiểm điểm ảnh của trang render ra để biết thay ảnh không làm sai nội dung/hướng.
 */

const W = 5000;
const H = 4000; // 20 MP > TRAN_DIEM_ANH_PDFJS

/**
 * Dữ liệu xám thô: nửa trái đen, nửa phải trắng. `png` = thêm byte bộ lọc PNG mỗi hàng: hàng đầu kiểu 0
 * (nguyên), các hàng sau kiểu 2 "Up" với chênh lệch 0 (giống hệt hàng trên) - phải giải đúng bộ lọc mới ra ảnh.
 */
function anhXam(png: boolean): Buffer {
  const dong = W + (png ? 1 : 0);
  const b = Buffer.alloc(dong * H, 255);
  for (let y = 0; y < H; y++) {
    const goc = y * dong;
    if (!png || y === 0) {
      if (png) b[goc] = 0;
      b.fill(0, goc + (png ? 1 : 0), goc + (png ? 1 : 0) + W / 2);
    } else {
      b[goc] = 2;
      b.fill(0, goc + 1, goc + 1 + W);
    }
  }
  return b;
}

/** Ảnh 1 bit đóng gói: nửa trái đen (bit 0), nửa phải trắng (bit 1) */
function anh1Bit(): Buffer {
  const dong = Math.ceil(W / 8);
  const b = Buffer.alloc(dong * H, 0);
  // Ranh giới đúng byte: 312 byte = 2496 điểm đen đầu hàng, phần còn lại trắng
  for (let y = 0; y < H; y++) b.fill(0xff, y * dong + 312, (y + 1) * dong);
  return b;
}

async function pdfMotAnh(o: { png?: boolean; rotate?: number; decode?: boolean; raw?: Buffer; jpeg?: Buffer; bit1?: boolean } = {}) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 480]);
  if (o.rotate) page.setRotation(degrees(o.rotate));
  let ref;
  if (o.jpeg) {
    ref = (await doc.embedJpg(o.jpeg)).ref;
  } else {
    const dict: Record<string, unknown> = { Type: "XObject", Subtype: "Image", Width: W, Height: H, ColorSpace: "DeviceGray", BitsPerComponent: o.bit1 ? 1 : 8, Filter: "FlateDecode" };
    if (o.png) dict.DecodeParms = { Predictor: 12, Columns: W, Colors: 1 };
    if (o.decode) dict.Decode = [1, 0];
    ref = doc.context.register(doc.context.stream(o.raw ?? zlib.deflateSync(o.bit1 ? anh1Bit() : anhXam(Boolean(o.png))), dict as never));
  }
  page.node.setXObject(PDFName.of("Im0"), ref);
  const noiDung = doc.context.stream("q 600 0 0 480 0 0 cm /Im0 Do Q");
  page.node.set(PDFName.of("Contents"), doc.context.register(noiDung));
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

/** Đọc ảnh trang đã render, trả độ sáng trung bình ở 1/4 trái và 1/4 phải */
async function sangTraiPhai(jpeg: Uint8Array): Promise<{ trai: number; phai: number; rong: number; cao: number }> {
  const { createCanvas, loadImage } = await import("@napi-rs/canvas");
  const anh = await loadImage(Buffer.from(jpeg));
  const c = createCanvas(anh.width, anh.height);
  const ctx = c.getContext("2d");
  ctx.drawImage(anh, 0, 0);
  const sang = (x0: number) => {
    const d = ctx.getImageData(x0, Math.floor(anh.height / 2) - 5, Math.floor(anh.width / 8), 10).data;
    let t = 0;
    for (let i = 0; i < d.length; i += 4) t += d[i]!;
    return t / (d.length / 4);
  };
  return { trai: sang(Math.floor(anh.width / 8)), phai: sang(Math.floor((anh.width * 5) / 8)), rong: anh.width, cao: anh.height };
}

async function anhTrongTrangThayThe(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  const xo = doc.getPage(0).node.Resources()!.lookup(PDFName.of("XObject")) as import("pdf-lib").PDFDict;
  const anh = doc.context.lookup(xo.get(PDFName.of("Im0"))) as PDFRawStream;
  // Stream ảnh gốc phải bị bỏ khỏi tệp mới - pdf-lib ghi mọi object trong context, kể cả không ai trỏ tới
  const conAnhGoc = doc.context
    .enumerateIndirectObjects()
    .some(([, o]) => o instanceof PDFRawStream && (o.dict.lookup(PDFName.of("Width")) as PDFNumber | undefined)?.asNumber() === W);
  assert.equal(conAnhGoc, false, "tệp thay thế còn chở ảnh gốc");
  return { rong: (anh.dict.lookup(PDFName.of("Width")) as PDFNumber).asNumber(), loc: anh.dict.lookup(PDFName.of("Filter"))!.toString() };
}

describe("coAnhQuaCo - dò rẻ trên byte thô", () => {
  it("thấy ảnh vượt ngưỡng; ảnh nhỏ và /ImageB của ProcSet thì không", async () => {
    assert.equal(coAnhQuaCo(await pdfMotAnh()), true);
    assert.equal(coAnhQuaCo(Buffer.from("<< /ProcSet [/PDF /ImageB /ImageC] /Width 9000 /Height 9000 >>")), false);
    assert.equal(coAnhQuaCo(Buffer.from("<< /Subtype /Image /Width 2480 /Height 3508 >>")), false, "300 dpi A4 = 8,7 MP");
    assert.ok(2480 * 3508 < TRAN_DIEM_ANH_PDFJS);
  });
});

describe("dungTrangThuNho + renderTrangJpeg", () => {
  for (const png of [false, true]) {
    it(`Flate xám 20 MP${png ? " có bộ lọc PNG" : ""}: thay bằng JPEG <= 2048 px, nội dung trang giữ nguyên`, async () => {
      const buf = await pdfMotAnh({ png });
      const nho = await dungTrangThuNho((await moPdfLib(buf))!, 1);
      assert.ok(nho, "phải thay được ảnh");
      const anh = await anhTrongTrangThayThe(nho);
      assert.equal(anh.loc, "/DCTDecode");
      assert.ok(anh.rong <= 2048, `ảnh còn ${anh.rong} px`);

      const [trang] = await renderTrangJpeg(buf, [1], { canhDaiPx: 1000, chatLuong: 0.85 });
      const s = await sangTraiPhai(trang!.jpeg);
      assert.ok(s.trai < 40 && s.phai > 215, `trái ${s.trai}, phải ${s.phai}: nửa trái phải đen, nửa phải trắng`);
    });
  }

  it("ảnh 1 bit 20 MP (scan đen trắng): pdf.js giải mã, mình thu nhỏ - thay bằng JPEG, nội dung giữ nguyên", async () => {
    const buf = await pdfMotAnh({ bit1: true });
    const nho = await dungTrangThuNho((await moPdfLib(buf))!, 1);
    assert.ok(nho, "phải thay được ảnh 1 bit");
    const anh = await anhTrongTrangThayThe(nho);
    assert.equal(anh.loc, "/DCTDecode");
    assert.ok(anh.rong <= 2048);
    const s = await sangTraiPhai((await renderTrangJpeg(buf, [1], { canhDaiPx: 1000, chatLuong: 0.85 }))[0]!.jpeg);
    assert.ok(s.trai < 40 && s.phai > 215, `trái ${s.trai}, phải ${s.phai}: bit 0 là đen, bit 1 là trắng`);
  });

  it("ảnh 1 bit mà pdf.js không trả ảnh khớp kích thước thì không thay - để pdf.js vẽ như cũ", async () => {
    const buf = await pdfMotAnh({ bit1: true });
    assert.equal(await dungTrangThuNho((await moPdfLib(buf))!, 1, async () => [{ rong: 10, cao: 10, data: new Uint8Array(20) }]), null);
  });

  it("JPEG lớn: thay bằng bản thu nhỏ, nội dung giữ nguyên", async () => {
    const { createCanvas } = await import("@napi-rs/canvas");
    const c = createCanvas(W, H);
    const g = c.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, W, H);
    g.fillStyle = "#000";
    g.fillRect(0, 0, W / 2, H);
    const buf = await pdfMotAnh({ jpeg: c.toBuffer("image/jpeg", 80) });
    const nho = await dungTrangThuNho((await moPdfLib(buf))!, 1);
    assert.ok(nho && (await anhTrongTrangThayThe(nho)).rong <= 2048);
    const s = await sangTraiPhai((await renderTrangJpeg(buf, [1], { canhDaiPx: 1000, chatLuong: 0.85 }))[0]!.jpeg);
    assert.ok(s.trai < 40 && s.phai > 215, `trái ${s.trai}, phải ${s.phai}`);
  });

  it("trang xoay 90 độ: pdf.js vẫn lo hình học - trang ra dọc, nửa đen nằm TRÊN", async () => {
    const buf = await pdfMotAnh({ rotate: 90 });
    const [trang] = await renderTrangJpeg(buf, [1], { canhDaiPx: 1000, chatLuong: 0.85 });
    const { createCanvas, loadImage } = await import("@napi-rs/canvas");
    const anh = await loadImage(Buffer.from(trang!.jpeg));
    assert.ok(anh.height > anh.width, "xoay 90 độ thì trang ngang thành dọc");
    const ctx = createCanvas(anh.width, anh.height).getContext("2d");
    ctx.drawImage(anh, 0, 0);
    const tren = ctx.getImageData(anh.width / 2, anh.height / 8, 1, 1).data[0]!;
    const duoi = ctx.getImageData(anh.width / 2, (anh.height * 7) / 8, 1, 1).data[0]!;
    assert.ok(tren < 40 && duoi > 215, `trên ${tren}, dưới ${duoi}`);
  });

  it("ảnh có /Decode (đảo màu) thì KHÔNG tự giải mã - để pdf.js lo cho đúng màu", async () => {
    const buf = await pdfMotAnh({ decode: true });
    assert.equal(await dungTrangThuNho((await moPdfLib(buf))!, 1), null);
  });

  it("bom nén: dữ liệu giải ra dài hơn ảnh khai thì dừng ở hàng cuối, phần ảnh hợp lệ vẫn dùng được", async () => {
    const thua = Buffer.concat([anhXam(false), Buffer.alloc(64 * 1024 * 1024, 255)]);
    const buf = await pdfMotAnh({ raw: zlib.deflateSync(thua) });
    assert.ok(await dungTrangThuNho((await moPdfLib(buf))!, 1));
  });

  it("dữ liệu cụt: hàng thiếu để trắng, vẫn ra trang", async () => {
    const cut = anhXam(false).subarray(0, W * (H / 2));
    const buf = await pdfMotAnh({ raw: zlib.deflateSync(cut) });
    assert.ok(await dungTrangThuNho((await moPdfLib(buf))!, 1));
  });

  it("pdf-lib đọc stream bằng VIEW trên buffer gốc (nhờ truyền Buffer: Buffer.slice là view) - không chép cả tệp", async () => {
    const buf = await pdfMotAnh();
    const src = (await moPdfLib(buf))!;
    const anh = src.context.enumerateIndirectObjects().find(([, o]) => o instanceof PDFRawStream && o.contents.length > 1000)![1] as PDFRawStream;
    assert.equal(anh.contents.buffer, buf.buffer, "stream ảnh phải trỏ thẳng vào buffer tệp");
  });

  it("trang ngoài khoảng hoặc tệp không phải PDF thì null, không ném", async () => {
    assert.equal(await dungTrangThuNho((await moPdfLib(await pdfMotAnh()))!, 2), null);
    assert.equal(await moPdfLib(Buffer.from("khong phai pdf")), null);
  });
});
