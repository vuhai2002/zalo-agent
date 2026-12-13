import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { tachTheDinhKemCuoiTin } from "./tach-the-dinh-kem-cuoi-tin.js";
import { describeForHistory, type ParsedMessage } from "./zalo-message-parser.js";
import { ghiChuMotTep } from "./zalo-media-attachment.js";

const tach = tachTheDinhKemCuoiTin;

describe("tachTheDinhKemCuoiTin", () => {
  it("không có đính kèm nào: giữ nguyên chữ (kể cả chữ giống thẻ)", () => {
    assert.deepEqual(tach("xem nè [gửi kèm 2 ảnh]", {}), { chu: "xem nè [gửi kèm 2 ảnh]", loiChepThoai: null, thoaiChuaNghe: null });
  });

  it("ảnh: bỏ đuôi '[gửi kèm N ảnh]'; ảnh không chú thích ra rỗng", () => {
    assert.equal(tach("ảnh lớp 12A [gửi kèm 1 ảnh]", { anh: true }).chu, "ảnh lớp 12A");
    assert.equal(tach("[gửi kèm 1 ảnh]", { anh: true }).chu, "");
    assert.equal(tach("[ảnh]", { anh: true }).chu, "");
  });

  it("tệp: bóc ĐÚNG số thẻ tệp thật - chữ người gõ giống thẻ ở cuối không bị nuốt (ca rà soát tái hiện)", () => {
    // Tin có 1 tệp a.pdf, chú thích người gõ kết bằng chuỗi giống thẻ
    assert.equal(tach('xem [tệp đính kèm "b.pdf"] [tệp đính kèm "a.pdf"]', { soTep: 1 }).chu, 'xem [tệp đính kèm "b.pdf"]');
    assert.equal(tach('[tệp âm thanh/video "ghi-am.m4a"]', { soTep: 1 }).chu, "");
    // tên tệp có ngoặc kép đã thoát (JSON.stringify)
    assert.equal(tach(`gửi ${ghiChuMotTep({ href: "x", ten: 'b "x".docx', duoiKhai: "docx", coKhai: 1 })}`, { soTep: 1 }).chu, "gửi");
  });

  it("video: bỏ thẻ video (kèm thời lượng)", () => {
    assert.equal(tach("clip nè [video gửi kèm, dài 0:33]", { video: true }).chu, "clip nè");
  });

  it("tin thoại: tách lời chép; chưa nghe được thì giữ LÝ DO (người vận hành phải thấy)", () => {
    assert.deepEqual(tach("[tin nhắn thoại 0:07, máy chép lời] mai họp lúc 9h nhé", { thoai: true }), {
      chu: "",
      loiChepThoai: "mai họp lúc 9h nhé",
      thoaiChuaNghe: null,
    });
    assert.deepEqual(tach("[tin nhắn thoại - bot chưa nghe được: hết suất chép lời giờ này]", { thoai: true }), {
      chu: "",
      loiChepThoai: null,
      thoaiChuaNghe: "hết suất chép lời giờ này",
    });
    assert.deepEqual(tach("[tin nhắn thoại]", { thoai: true }), { chu: "", loiChepThoai: null, thoaiChuaNghe: null });
  });

  it("khớp đúng chữ parser thật sinh ra (describeForHistory) - đổi định dạng thẻ ở parser là đỏ ở đây", () => {
    const msg = {
      text: "chú thích",
      images: [{ url: "u" }],
      files: [{ href: "h", ten: "a.pdf", duoiKhai: "pdf", coKhai: 1 }],
    } as unknown as ParsedMessage;
    assert.equal(tach(describeForHistory(msg), { anh: true, soTep: 1 }).chu, "chú thích");
  });

  it("thẻ ở GIỮA chữ (người dùng tự gõ) không bị bóc", () => {
    assert.equal(tach("[gửi kèm 1 ảnh] là gì vậy", { anh: true }).chu, "[gửi kèm 1 ảnh] là gì vậy");
  });
});
