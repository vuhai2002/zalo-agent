import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chuanHoaKieuChu, docKieuChuTinDen, kieuChoChuDaCat, kieuChuSangJson, kieuChuTuJson } from "./kieu-chu-zalo.js";

describe("chuanHoaKieuChu", () => {
  it("tách span nhiều mã của tin rtf thành span một mã, bỏ mã lạ", () => {
    // f_13 (chữ nhỏ), ind_20 (thụt lề), màu hex ngoài 4 màu: bot không có cú pháp -> bỏ
    assert.deepEqual(chuanHoaKieuChu([{ start: 0, len: 5, st: "f_18,b,c_db342e,f_13,ind_20,c_123456" }], 10), [
      { start: 0, len: 5, st: "f_18" },
      { start: 0, len: 5, st: "b" },
      { start: 0, len: 5, st: "c_db342e" },
    ]);
  });

  it("offset không phải số nguyên, âm, len 0, st không phải chuỗi: bỏ", () => {
    const rac = [
      { start: 1.5, len: 2, st: "b" },
      { start: -1, len: 2, st: "b" },
      { start: 0, len: 0, st: "b" },
      { start: "0", len: "x", st: "b" },
      { start: 0, len: 2, st: 7 },
      null,
      "b",
    ];
    assert.deepEqual(chuanHoaKieuChu(rac, 10), []);
  });

  it("cắt span vượt chữ, bỏ span bắt đầu ngoài chữ", () => {
    assert.deepEqual(chuanHoaKieuChu([{ start: 3, len: 50, st: "i" }, { start: 10, len: 2, st: "b" }], 10), [{ start: 3, len: 7, st: "i" }]);
  });

  it("trần 500 span đầu vào", () => {
    const nhieu = Array.from({ length: 600 }, (_, i) => ({ start: i, len: 1, st: "b" }));
    assert.equal(chuanHoaKieuChu(nhieu, 1000).length, 500);
  });

  it("trần 500 tính trên span ĐẦU RA: chuẩn hóa lần hai (đọc lại từ DB) ra y hệt lần một", () => {
    // 300 mục gộp hai mã = 600 span; lượt hiện tại và lượt sau phải cùng một bộ span
    const gop = Array.from({ length: 300 }, (_, i) => ({ start: i, len: 1, st: "b,c_db342e" }));
    const lan1 = chuanHoaKieuChu(gop, 1000);
    assert.equal(lan1.length, 500);
    assert.deepEqual(chuanHoaKieuChu(lan1, 1000), lan1);
  });

  it("không phải mảng -> rỗng", () => {
    for (const v of [null, undefined, {}, "b", 3]) assert.deepEqual(chuanHoaKieuChu(v, 10), []);
  });
});

describe("docKieuChuTinDen", () => {
  const rtf = (params: unknown) => ({ action: "rtf", title: "Thư mời họp", params });

  it("đọc styles của tin webchat rtf", () => {
    const ra = docKieuChuTinDen("webchat", rtf('{"styles":[{"start":0,"len":7,"st":"b,c_db342e"}]}'), "Thư mời họp");
    assert.deepEqual(ra, [{ start: 0, len: 7, st: "b" }, { start: 0, len: 7, st: "c_db342e" }]);
  });

  it("không phải rtf / JSON hỏng / params không phải chuỗi -> rỗng", () => {
    assert.deepEqual(docKieuChuTinDen("chat.photo", rtf('{"styles":[{"start":0,"len":1,"st":"b"}]}'), "x"), []);
    assert.deepEqual(docKieuChuTinDen("webchat", rtf("{hỏng"), "x"), []);
    assert.deepEqual(docKieuChuTinDen("webchat", rtf({ styles: [] }), "x"), []);
    assert.deepEqual(docKieuChuTinDen("webchat", { action: "msginfo.actionlist", params: "{}" }, "x"), []);
    assert.deepEqual(docKieuChuTinDen("webchat", "chuỗi thường", "x"), []);
  });
});

describe("kieuChoChuDaCat", () => {
  it("lùi offset đúng bằng khoảng trắng đầu bị cắt; span nằm trọn trong phần cắt thì bỏ", () => {
    const kieu = [
      { start: 0, len: 2, st: "b" as const },
      { start: 1, len: 4, st: "i" as const },
      { start: 2, len: 3, st: "u" as const },
    ];
    assert.deepEqual(kieuChoChuDaCat(kieu, "  abc"), [
      { start: 0, len: 3, st: "i" },
      { start: 0, len: 3, st: "u" },
    ]);
  });

  it("không có khoảng trắng đầu -> giữ nguyên", () => {
    const kieu = [{ start: 0, len: 2, st: "b" as const }];
    assert.deepEqual(kieuChoChuDaCat(kieu, "ab"), kieu);
  });
});

describe("cột dinh_dang (JSON)", () => {
  it("rỗng -> null; có -> đọc lại đúng; hỏng -> undefined", () => {
    assert.equal(kieuChuSangJson([], 5), null);
    assert.equal(kieuChuSangJson(undefined, 5), null);
    const json = kieuChuSangJson([{ start: 0, len: 9, st: "b" }], 5);
    assert.equal(json, '[{"start":0,"len":5,"st":"b"}]', "ghi đã cắt gọn trong chữ");
    assert.deepEqual(kieuChuTuJson(json, 5), [{ start: 0, len: 5, st: "b" }]);
    assert.equal(kieuChuTuJson("{hỏng", 5), undefined);
    assert.equal(kieuChuTuJson(null, 5), undefined);
    assert.equal(kieuChuTuJson("[]", 5), undefined);
  });
});
