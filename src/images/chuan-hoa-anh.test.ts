import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import { cleanupTestEnv, setupTestEnv } from "../shared/test-env-setup.js";
import { LoiTienTrinhConBiNgat } from "../shared/chay-tien-trinh-con-co-tran.js";
import { nhanDienDinhDangAnh, quyetDinhChuanHoa } from "./quyet-dinh-chuan-hoa-anh.js";
import { coDich } from "./giai-ma-thu-nho-anh.js";
import type { ChayNhomThuNho } from "./chuan-hoa-anh-den.js";

let dataDir: string;
let den: typeof import("./chuan-hoa-anh-den.js");

before(async () => {
  dataDir = setupTestEnv({ IMAGE_MAX_EDGE_PX: "1536", IMAGE_MAX_MEGAPIXELS: "30" });
  den = await import("./chuan-hoa-anh-den.js");
});
after(async () => {
  (await import("../conversation/database.js")).closeDatabase();
  cleanupTestEnv(dataDir);
});

const anh = (w: number, h: number, kieu: "png" | "jpeg" | "webp" = "png") => {
  const c = createCanvas(w, h);
  const g = c.getContext("2d");
  g.fillStyle = "#c00";
  g.fillRect(0, 0, w, h);
  return kieu === "png" ? c.toBuffer("image/png") : kieu === "jpeg" ? c.toBuffer("image/jpeg") : c.toBuffer("image/webp");
};
const THONG_SO = { canhDai: 1536, tranMegaPixel: 30 };

describe("nhận diện định dạng bằng byte", () => {
  it("jpeg/png/webp/gif/tiff/heic/avif; byte lạ thì null", () => {
    assert.equal(nhanDienDinhDangAnh(anh(4, 4, "jpeg")), "jpeg");
    assert.equal(nhanDienDinhDangAnh(anh(4, 4, "png")), "png");
    assert.equal(nhanDienDinhDangAnh(anh(4, 4, "webp")), "webp");
    assert.equal(nhanDienDinhDangAnh(Buffer.from("GIF89a\x04\x00\x04\x00\x00\x00\x00", "latin1")), "gif");
    assert.equal(nhanDienDinhDangAnh(Buffer.from("II*\0\x08\0\0\0\0\0\0\0", "latin1")), "tiff");
    assert.equal(nhanDienDinhDangAnh(Buffer.from("\0\0\0\x18ftypheic\0\0\0\0", "latin1")), "heic");
    assert.equal(nhanDienDinhDangAnh(Buffer.from("\0\0\0\x18ftypavif\0\0\0\0", "latin1")), "avif");
    // Đuôi .jpg do client khai nhưng byte là zip -> không phải ảnh
    assert.equal(nhanDienDinhDangAnh(Buffer.from("PK\x03\x04\x14\0\0\0\0\0\0\0", "latin1")), null);
  });
});

describe("quyết định chuẩn hóa", () => {
  it("MỌI ảnh đều giải mã lại, kể cả ảnh nhỏ đúng định dạng (byte rác mang đầu hợp lệ không được tới model)", () => {
    assert.deepEqual(quyetDinhChuanHoa(anh(800, 600), THONG_SO), { loai: "thu-nho", dinhDang: "png" });
    assert.deepEqual(quyetDinhChuanHoa(anh(640, 480, "webp"), THONG_SO), { loai: "thu-nho", dinhDang: "webp" });
  });
  it("cạnh dài vượt trần -> thu nhỏ", () => {
    assert.deepEqual(quyetDinhChuanHoa(anh(2000, 1000, "jpeg"), THONG_SO), { loai: "thu-nho", dinhDang: "jpeg" });
  });
  it("quá trần điểm ảnh -> từ chối TRƯỚC khi giải mã", () => {
    // PNG khai 9000x9000 = 81 MP trong IHDR: chỉ cần 24 byte đầu để biết
    const ihdr = Buffer.alloc(33);
    ihdr.writeUInt32BE(0x89504e47, 0);
    ihdr.writeUInt32BE(0x0d0a1a0a, 4);
    ihdr.writeUInt32BE(9000, 16);
    ihdr.writeUInt32BE(9000, 20);
    assert.deepEqual(quyetDinhChuanHoa(ihdr, THONG_SO), { loai: "loi", lyDo: "qua-lon" });
  });
  it("tif -> định dạng chưa hỗ trợ; byte lạ -> không phải ảnh; heic -> thu nhỏ", () => {
    assert.deepEqual(quyetDinhChuanHoa(Buffer.from("MM\0*\0\0\0\x08\0\0\0\0", "latin1"), THONG_SO), { loai: "loi", lyDo: "dinh-dang-chua-ho-tro" });
    assert.deepEqual(quyetDinhChuanHoa(Buffer.from("hello world!!", "latin1"), THONG_SO), { loai: "loi", lyDo: "khong-phai-anh" });
    assert.deepEqual(quyetDinhChuanHoa(Buffer.from("\0\0\0\x18ftypheic\0\0\0\0", "latin1"), THONG_SO), { loai: "thu-nho", dinhDang: "heic" });
  });
  it("HEIC/AVIF: đọc cỡ từ hộp ispe để chặn bom kích thước TRƯỚC khi giải mã", () => {
    const ispe = (w: number, h: number) => {
      const b = Buffer.alloc(20);
      b.writeUInt32BE(20, 0);
      b.write("ispe", 4, "latin1");
      b.writeUInt32BE(w, 12);
      b.writeUInt32BE(h, 16);
      return b;
    };
    const heic = Buffer.concat([Buffer.from("\0\0\0\x18ftypheic\0\0\0\0mif1heic", "latin1"), ispe(512, 512), ispe(8000, 6000)]);
    assert.deepEqual(quyetDinhChuanHoa(heic, THONG_SO), { loai: "loi", lyDo: "qua-lon" }, "48 MP > trần 30 MP");
  });

  it("brand chung mif1: có brand tương thích avif -> AVIF, không thì HEIC; heim/heis heic-decode từ chối -> không nhận", () => {
    assert.equal(nhanDienDinhDangAnh(Buffer.from("\0\0\0\x18ftypmif1\0\0\0\0avifmif1", "latin1")), "avif");
    assert.equal(nhanDienDinhDangAnh(Buffer.from("\0\0\0\x18ftypmif1\0\0\0\0heicmif1", "latin1")), "heic");
    assert.equal(nhanDienDinhDangAnh(Buffer.from("\0\0\0\x18ftypheim\0\0\0\0heimmif1", "latin1")), null);
  });

  it("cỡ đích giữ tỉ lệ, không phóng to ảnh nhỏ", () => {
    assert.deepEqual(coDich(4000, 3000, 1536), { rong: 1536, cao: 1152 });
    assert.deepEqual(coDich(600, 400, 1536), { rong: 600, cao: 400 });
  });
});

describe("điều phối chuẩn hóa nhiều ảnh", () => {
  const ok = (n: number) => ({ ok: true as const, jpeg: Buffer.from(`j${n}`), rong: 10, cao: 10 });

  it("chia nhóm tối đa 25 tấm", async () => {
    const nhom: number[] = [];
    const chay: ChayNhomThuNho = async (ds) => {
      nhom.push(ds.length);
      return ds.map((_, i) => ok(i));
    };
    const to = anh(2000, 1500, "jpeg");
    const kq = await den.chuanHoaCacAnh([...Array.from({ length: 30 }, () => to), anh(100, 100)], chay);
    assert.deepEqual(nhom, [25, 6], "kể cả tấm nhỏ cũng vào tiến trình con");
    assert.equal(kq.filter((k) => k.ok).length, 31);
  });

  it("một tấm làm sập cả nhóm -> chia đôi khoanh vùng, chỉ đúng tấm đó hỏng (vượt RAM = quá lớn)", async () => {
    const to = anh(2000, 1500, "jpeg");
    const doc = Buffer.concat([to, Buffer.from("DOC")]);
    const chay: ChayNhomThuNho = async (ds) => {
      if (ds.some((d) => d.buf.subarray(-3).toString() === "DOC")) throw new LoiTienTrinhConBiNgat("vuot-ram", "x");
      return ds.map((_, i) => ok(i));
    };
    const kq = await den.chuanHoaCacAnh([to, doc, to], chay);
    assert.deepEqual(kq.map((k) => (k.ok ? "ok" : k.lyDo)), ["ok", "qua-lon", "ok"]);
    // 8 tấm, 1 tấm độc: CHIA ĐÔI chỉ cần 7 lần chạy (8, 4+4, 2+2, 1+1); chạy lại từng tấm là 9
    let lan = 0;
    const dem: ChayNhomThuNho = async (ds) => {
      lan++;
      return chay(ds);
    };
    await den.chuanHoaCacAnh([to, to, to, to, to, to, to, doc], dem);
    assert.equal(lan, 7);
    // Lỗi KHÁC vượt RAM (hết giờ, sập): không chia đôi (mỗi tầng chờ trọn hạn giờ) - chạy từng tấm riêng
    let lanHetGio = 0;
    const hetGio: ChayNhomThuNho = async (ds) => {
      lanHetGio++;
      if (ds.some((d) => d.buf.subarray(-3).toString() === "DOC")) throw new LoiTienTrinhConBiNgat("het-gio", "x");
      return chay(ds.filter((d) => d.buf.subarray(-3).toString() !== "DOC"));
    };
    const kqHetGio = await den.chuanHoaCacAnh([to, to, to, to, to, to, to, doc], hetGio);
    assert.equal(lanHetGio, 9, "1 lần cả nhóm + 8 lần từng tấm (chia đôi thì 7)");
    assert.equal(kqHetGio.filter((k) => k.ok).length, 7);
  });

  it("HEIC đi HAI bước: mỗi tấm một con chỉ giải mã (không lẫn ảnh khác), rồi RGBA vào nhóm nén JPEG", async () => {
    const heic = Buffer.from("\0\0\0\x18ftypheic\0\0\0\0rest", "latin1");
    const to = anh(2000, 1500, "jpeg");
    const cacLan: string[][] = [];
    const chay: ChayNhomThuNho = async (ds) => {
      cacLan.push(ds.map((d) => d.dinhDang));
      return ds.map((d) =>
        d.dinhDang === "heic" ? { ok: true as const, rgba: Buffer.alloc(16), rong: 2, cao: 2 } : { ok: true as const, jpeg: Buffer.from(d.dinhDang), rong: 2, cao: 2 },
      );
    };
    const kq = await den.chuanHoaCacAnh([heic, to, heic], chay);
    assert.deepEqual(cacLan, [["heic"], ["heic"], ["rgba", "rgba", "jpeg"]]);
    assert.ok(kq.every((k) => k.ok && k.mediaType === "image/jpeg"));
    assert.equal(kq[0]!.ok && kq[0]!.data.toString(), "rgba", "tấm HEIC nhận đúng JPEG của bước 2");
  });

  it("HEIC: RGBA đầy nhóm (24 MB) thì NÉN NGAY, không dồn hết trong tiến trình cha", async () => {
    const heic = Buffer.from("\0\0\0\x18ftypheic\0\0\0\0rest", "latin1");
    const cacLan: string[][] = [];
    const chay: ChayNhomThuNho = async (ds) => {
      cacLan.push(ds.map((d) => d.dinhDang));
      return ds.map((d) =>
        d.dinhDang === "heic" ? { ok: true as const, rgba: Buffer.alloc(13 * 1024 * 1024), rong: 2, cao: 2 } : { ok: true as const, jpeg: Buffer.from("j"), rong: 2, cao: 2 },
      );
    };
    await den.chuanHoaCacAnh([heic, heic, heic], chay);
    // Hai RGBA 13 MB vượt trần nhóm 24 MB -> nén (hai nhóm) TRƯỚC khi giải mã tấm HEIC thứ ba
    assert.deepEqual(cacLan, [["heic"], ["heic"], ["rgba"], ["rgba"], ["heic"], ["rgba"]]);
  });

  it("HEIC lỗi ở bước giải mã -> đúng lý do, không vào bước nén", async () => {
    const heic = Buffer.from("\0\0\0\x18ftypheic\0\0\0\0rest", "latin1");
    const cacLan: number[] = [];
    const chay: ChayNhomThuNho = async (ds) => {
      cacLan.push(ds.length);
      return ds.map(() => ({ ok: false as const, quaLon: true }));
    };
    const kq = await den.chuanHoaCacAnh([heic], chay);
    assert.deepEqual(kq, [{ ok: false, lyDo: "qua-lon" }]);
    assert.deepEqual(cacLan, [1]);
  });

  it("tấm con báo lỗi riêng -> không đọc được / quá lớn đúng tấm", async () => {
    const to = anh(2000, 1500, "jpeg");
    const chay: ChayNhomThuNho = async () => [ok(0), { ok: false, quaLon: false }, { ok: false, quaLon: true }];
    const kq = await den.chuanHoaCacAnh([to, to, to], chay);
    assert.deepEqual(kq.map((k) => (k.ok ? "ok" : k.lyDo)), ["ok", "khong-doc-duoc", "qua-lon"]);
  });
});
