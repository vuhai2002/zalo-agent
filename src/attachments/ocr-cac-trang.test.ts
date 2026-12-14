import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LoiTienTrinhConBiNgat } from "../shared/chay-tien-trinh-con-co-tran.js";
import { createHourlyRateLimit } from "../shared/hourly-rate-limit.js";
import type { KetQuaChepTrang } from "../agent/vision-ocr-page.js";
import { CHO_THU_LAI_MS, ocrCacTrang, type PhuThuocOcr } from "./ocr-cac-trang.js";

const soCuaAnh = (anh: { base64: string }) => Buffer.from(anh.base64, "base64")[2]!;
const ok = (text: string, truncated = false): KetQuaChepTrang => ({ ok: true, text, truncated });
const loiTam: KetQuaChepTrang = { ok: false, tam: true, sietNhip: false };
const sietNhip: KetQuaChepTrang = { ok: false, tam: true, sietNhip: true };
const loiVinhVien: KetQuaChepTrang = { ok: false, tam: false, sietNhip: false };

function phuThuoc(p: Partial<PhuThuocOcr> & { tranGio?: number } = {}): PhuThuocOcr & { dinh: () => number; da_ngu: number[] } {
  let dangChay = 0;
  let dinh = 0;
  const da_ngu: number[] = [];
  return {
    docDuocAnh: async () => true,
    render: async (_buf, so) => so.map((s) => ({ so: s, jpeg: new Uint8Array([0xff, 0xd8, s]) })),
    chep: async (anh) => {
      dangChay++;
      dinh = Math.max(dinh, dangChay);
      await new Promise((r) => setTimeout(r, 5));
      dangChay--;
      return ok(`chu trang ${soCuaAnh(anh)}`);
    },
    gioiHan: createHourlyRateLimit({ limit: () => p.tranGio ?? 100, buildReason: () => "hết" }),
    songSong: 2,
    ngu: async (ms) => void da_ngu.push(ms),
    random: () => 0.5,
    dinh: () => dinh,
    da_ngu,
    ...p,
  };
}

describe("ocrCacTrang - trần và lý do", () => {
  it("trần giờ 5, xin 7 trang (lộn thứ tự) -> 5 trang ĐẦU được chép, 2 trang cuối het-tran-gio", async () => {
    const d = phuThuoc({ tranGio: 5 });
    const kq = await ocrCacTrang(Buffer.alloc(1), [7, 1, 2, 3, 4, 5, 6], "a:u1", d);
    assert.deepEqual(kq.trang.map((t) => t.so), [1, 2, 3, 4, 5]);
    assert.deepEqual(kq.boQua, [
      { so: 6, lyDo: "het-tran-gio" },
      { so: 7, lyDo: "het-tran-gio" },
    ]);
  });

  it("model chính không đọc được ảnh -> mọi trang model-khong-doc-anh, không render, không tốn suất", async () => {
    let daRender = false;
    const d = phuThuoc({
      tranGio: 1,
      docDuocAnh: async () => false,
      render: async () => {
        daRender = true;
        return [];
      },
    });
    const kq = await ocrCacTrang(Buffer.alloc(1), [1, 2], "a:u4", d);
    assert.deepEqual(kq.boQua.map((b) => b.lyDo), ["model-khong-doc-anh", "model-khong-doc-anh"]);
    assert.equal(daRender, false);
    assert.equal(d.gioiHan.check("a:u4").ok, true, "không được trừ suất");
  });

  it("model trả chữ rỗng (trang trắng thật) -> coi như ĐÃ CHÉP, không hoàn suất để chép lại mãi", async () => {
    const d = phuThuoc({ tranGio: 1, chep: async () => ok("  ") });
    const kq = await ocrCacTrang(Buffer.alloc(1), [1], "a:u8", d);
    assert.deepEqual(kq.trang, [{ so: 1, chu: "[trang trống]", cut: false }]);
    assert.deepEqual(kq.boQua, []);
  });
});

describe("ocrCacTrang - đường ống song song", () => {
  it("đọc đúng songSong trang cùng lúc, tận dụng hết (không quá, không thiếu)", async () => {
    const d = phuThuoc({ songSong: 4 });
    const kq = await ocrCacTrang(Buffer.alloc(1), Array.from({ length: 12 }, (_, i) => i + 1), "a:u2", d);
    assert.equal(kq.trang.length, 12);
    assert.equal(d.dinh(), 4);
  });

  it("render cụm SAU trong lúc đọc cụm trước (không đợi đọc xong mới render tiếp)", async () => {
    const suKien: string[] = [];
    let moCumDau!: () => void;
    const chanCumDau = new Promise<void>((r) => (moCumDau = r));
    const d = phuThuoc({
      songSong: 2,
      render: async (_buf, so) => {
        suKien.push(`render ${so.join(",")}`);
        if (so.includes(3)) moCumDau(); // cụm 2 đã render khi cụm 1 còn đang đọc
        return so.map((s) => ({ so: s, jpeg: new Uint8Array([0xff, 0xd8, s]) }));
      },
      chep: async (anh) => {
        if (soCuaAnh(anh) <= 2) await chanCumDau;
        suKien.push(`doc xong ${soCuaAnh(anh)}`);
        return ok("x");
      },
    });
    await ocrCacTrang(Buffer.alloc(1), [1, 2, 3, 4], "a:u9", d);
    assert.ok(suKien.indexOf("render 3,4") < suKien.indexOf("doc xong 1"), suKien.join(" | "));
  });

  it("cụm render ít nhất 5, tối đa 8 trang; cụm chứa trang độc hỏng thì CHỈ cụm đó mất", async () => {
    const cacCum: number[][] = [];
    const d = phuThuoc({
      songSong: 3,
      render: async (_buf, so) => {
        cacCum.push(so);
        if (so.includes(7)) throw new Error("bị giết vì vượt RAM");
        return so.map((s) => ({ so: s, jpeg: new Uint8Array([0xff, 0xd8, s]) }));
      },
    });
    const kq = await ocrCacTrang(Buffer.alloc(1), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], "a:u7", d);
    assert.deepEqual(cacCum, [[1, 2, 3, 4, 5], [6, 7, 8, 9, 10], [11, 12]]);
    assert.deepEqual(kq.trang.map((t) => t.so), [1, 2, 3, 4, 5, 11, 12]);
    assert.deepEqual(kq.boQua.map((b) => b.so), [6, 7, 8, 9, 10]);
  });

  it("render HẾT GIỜ thì dừng hẳn các cụm sau; render hỏng thường thì hoàn suất, không ném", async () => {
    const cacCum: number[][] = [];
    const d = phuThuoc({
      render: async (_buf, so) => {
        cacCum.push(so);
        throw new LoiTienTrinhConBiNgat("het-gio", "hết giờ");
      },
    });
    const kq = await ocrCacTrang(Buffer.alloc(1), Array.from({ length: 12 }, (_, i) => i + 1), "a:u10", d);
    assert.equal(cacCum.length, 1, "chỉ được thử MỘT cụm");
    assert.equal(kq.boQua.length, 12);
    assert.equal(d.gioiHan.check("a:u10").ok, true, "trang hỏng hoàn suất");
  });
});

describe("ocrCacTrang - thử lại từng trang", () => {
  it("lỗi tạm: thử lại tối đa 2 lần, chờ ~1s rồi ~3s; lần 3 được thì trang thành công", async () => {
    let lan = 0;
    const d = phuThuoc({ chep: async () => (++lan < 3 ? loiTam : ok("đọc được")) });
    const kq = await ocrCacTrang(Buffer.alloc(1), [1], "a:r1", d);
    assert.deepEqual(kq.trang, [{ so: 1, chu: "đọc được", cut: false }]);
    assert.deepEqual(d.da_ngu, [...CHO_THU_LAI_MS]);
  });

  it("lỗi tạm quá 2 lần thử lại: trang vào boQua (không cache), hoàn suất", async () => {
    let lan = 0;
    const d = phuThuoc({ tranGio: 1, chep: async () => (lan++, loiTam) });
    const kq = await ocrCacTrang(Buffer.alloc(1), [1], "a:r2", d);
    assert.equal(lan, 3);
    assert.deepEqual(kq.boQua, [{ so: 1, lyDo: "loi" }]);
    assert.equal(d.gioiHan.check("a:r2").ok, true);
  });

  it("lỗi vĩnh viễn (ảnh hỏng, khóa sai): KHÔNG thử lại", async () => {
    let lan = 0;
    const d = phuThuoc({ chep: async () => (lan++, loiVinhVien) });
    const kq = await ocrCacTrang(Buffer.alloc(1), [1], "a:r3", d);
    assert.equal(lan, 1);
    assert.deepEqual(d.da_ngu, []);
    assert.deepEqual(kq.boQua, [{ so: 1, lyDo: "loi" }]);
  });

  it("bị siết nhịp: GIẢM song song cho phần còn lại của tệp", async () => {
    let soLoiGoi = 0;
    let dangChay = 0;
    let dinhSau = 0;
    const d = phuThuoc({
      songSong: 4,
      chep: async (anh) => {
        soLoiGoi++;
        if (soLoiGoi === 1) return sietNhip;
        // Lời gọi đang dở lúc bị siết vẫn chạy nốt (không hủy được); lời gọi BẮT ĐẦU sau loạt đầu tiên
        // phải thấy tổng số luồng đang chạy <= trần mới (4 -> 2)
        dangChay++;
        if (soLoiGoi > 4) dinhSau = Math.max(dinhSau, dangChay);
        await new Promise((r) => setTimeout(r, 5));
        dangChay--;
        void anh;
        return ok("x");
      },
    });
    const kq = await ocrCacTrang(Buffer.alloc(1), Array.from({ length: 12 }, (_, i) => i + 1), "a:r4", d);
    assert.equal(kq.trang.length, 12, "trang bị siết được thử lại và đọc xong");
    assert.ok(dinhSau > 0 && dinhSau <= 2, `sau khi bị siết nhịp vẫn chạy ${dinhSau} luồng`);
  });

  it("bản bị cắt (chạm trần token ra): đọc lại MỘT lần với trần gấp đôi", async () => {
    const tran: boolean[] = [];
    const d = phuThuoc({
      chep: async (_anh, { tranGapDoi }) => {
        tran.push(tranGapDoi);
        return tranGapDoi ? ok("đủ") : ok("dở", true);
      },
    });
    const kq = await ocrCacTrang(Buffer.alloc(1), [1], "a:r5", d);
    assert.deepEqual(tran, [false, true]);
    assert.deepEqual(kq.trang, [{ so: 1, chu: "đủ", cut: false }]);
  });

  it("gấp đôi rồi vẫn bị cắt: giữ bản dở, đánh dấu cut, không đọc lại nữa", async () => {
    let lan = 0;
    const d = phuThuoc({ chep: async () => (lan++, ok("dở", true)) });
    const kq = await ocrCacTrang(Buffer.alloc(1), [1], "a:r6", d);
    assert.equal(lan, 2);
    assert.deepEqual(kq.trang, [{ so: 1, chu: "dở", cut: true }]);
  });
});

describe("ocrCacTrang - cụm render và bản bị cắt rỗng", () => {
  it("đọc 1 trang mỗi lúc (router hay 429) vẫn render theo cụm 5 trang, không sinh tiến trình con cho từng trang", async () => {
    const cacCum: number[][] = [];
    const d = phuThuoc({
      songSong: 1,
      render: async (_buf, so) => {
        cacCum.push(so);
        return so.map((s) => ({ so: s, jpeg: new Uint8Array([0xff, 0xd8, s]) }));
      },
    });
    const kq = await ocrCacTrang(Buffer.alloc(1), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], "a:cum", d);
    assert.equal(kq.trang.length, 10);
    assert.deepEqual(cacCum.map((c) => c.length), [5, 5]);
  });

  it("bản bị cắt mà RỖNG kể cả sau lần đọc lại trần gấp đôi: không lưu như trang trắng, trang đó hỏng để lần sau đọc lại", async () => {
    let lan = 0;
    const d = phuThuoc({
      chep: async () => {
        lan++;
        return ok("", true);
      },
    });
    const kq = await ocrCacTrang(Buffer.alloc(1), [1], "a:cut-rong", d);
    assert.equal(lan, 2, "đọc lại một lần với trần gấp đôi");
    assert.deepEqual(kq.trang, []);
    assert.deepEqual(kq.boQua, [{ so: 1, lyDo: "loi" }]);
  });

  it("trang trắng THẬT (không bị cắt, chữ rỗng) vẫn lưu là [trang trống]", async () => {
    const d = phuThuoc({ chep: async () => ok("", false) });
    const kq = await ocrCacTrang(Buffer.alloc(1), [1], "a:trang-trang", d);
    assert.deepEqual(kq.trang.map((t) => t.chu), ["[trang trống]"]);
  });
});
