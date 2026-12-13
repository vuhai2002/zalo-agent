import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MessageItem } from "../../dashboard-api-client";
import { chuHienThiCuaTin } from "./chu-hien-thi-cua-tin";
import { coTep, mauTep, thoiLuong } from "./dinh-dang-thoi-luong-co-tep";
import { gopAlbumAnh } from "./gop-album-anh";
import { spanTuKieuChu } from "./zalo-text-style-spans";

const ANH = { url: "https://f.zdn.vn/a.jpg", rong: 10, cao: 10 };
const tin = (id: number, extra: Partial<MessageItem> = {}): MessageItem => ({ id, role: "user", content: "", createdAt: "2026-12-13T03:00:00Z", senderName: "Lan", ...extra });

describe("chuHienThiCuaTin: bóc thẻ chữ đã có thẻ thật", () => {
  it("tin cũ không có hienThi: giữ nguyên chữ", () => {
    assert.deepEqual(chuHienThiCuaTin({ content: "xem nè [gửi kèm 2 ảnh]" }), { chu: "xem nè [gửi kèm 2 ảnh]", loiChepThoai: null });
  });

  it("ảnh: bỏ đuôi '[gửi kèm N ảnh]', ảnh không chú thích ('[ảnh]') ra rỗng", () => {
    assert.equal(chuHienThiCuaTin({ content: "ảnh lớp 12A [gửi kèm 1 ảnh]", hienThi: { anh: [ANH] } }).chu, "ảnh lớp 12A");
    assert.equal(chuHienThiCuaTin({ content: "[gửi kèm 1 ảnh]", hienThi: { anh: [ANH] } }).chu, "");
    assert.equal(chuHienThiCuaTin({ content: "[ảnh]", hienThi: { anh: [ANH] } }).chu, "");
  });

  it("tệp: bỏ mọi thẻ tệp ở đuôi, kể cả tên có ngoặc kép đã thoát; chữ người gõ giữ nguyên", () => {
    const h = { tep: [{ ten: "a.pdf", duoi: "pdf", coByte: 1 }, { ten: 'b "x".docx', duoi: "docx", coByte: 1 }] };
    assert.equal(chuHienThiCuaTin({ content: 'gửi anh [tệp đính kèm "a.pdf"] [tệp đính kèm "b \\"x\\".docx"]', hienThi: h }).chu, "gửi anh");
    assert.equal(chuHienThiCuaTin({ content: '[tệp âm thanh/video "ghi-am.m4a"]', hienThi: { tep: [{ ten: "ghi-am.m4a", duoi: "m4a", coByte: 1 }] } }).chu, "");
  });

  it("video: bỏ thẻ video; tin thoại: tách lời chép ra riêng", () => {
    assert.equal(chuHienThiCuaTin({ content: "clip nè [video gửi kèm, dài 0:33]", hienThi: { video: { thoiLuongMs: 33000, rong: 1, cao: 1, anhBia: null } } }).chu, "clip nè");
    assert.deepEqual(chuHienThiCuaTin({ content: "[tin nhắn thoại 0:07, máy chép lời] mai họp lúc 9h nhé", hienThi: { thoai: { thoiLuongMs: 7000 } } }), {
      chu: "",
      loiChepThoai: "mai họp lúc 9h nhé",
    });
    assert.deepEqual(chuHienThiCuaTin({ content: "[tin nhắn thoại]", hienThi: { thoai: { thoiLuongMs: 7000 } } }), { chu: "", loiChepThoai: null });
  });

  it("thẻ ở GIỮA chữ (người dùng tự gõ) không bị bóc", () => {
    assert.equal(chuHienThiCuaTin({ content: "[gửi kèm 1 ảnh] là gì vậy", hienThi: { anh: [ANH] } }).chu, "[gửi kèm 1 ảnh] là gì vậy");
  });
});

describe("gopAlbumAnh", () => {
  const anh = (id: number, albumId: string, viTri: number, extra: Partial<MessageItem> = {}) =>
    tin(id, { content: "[gửi kèm 1 ảnh]", hienThi: { anh: [ANH], album: { id: albumId, viTri, tong: 3 } }, ...extra });
  const chiAnh = (m: MessageItem) => Boolean(m.hienThi?.anh?.length) && !chuHienThiCuaTin(m).chu;

  it("ảnh liền nhau cùng album gộp một khối, xếp theo vị trí; khác album hoặc xen tin chữ thì tách", () => {
    const k = gopAlbumAnh([anh(1, "A", 2), anh(2, "A", 0), anh(3, "A", 1), tin(4, { content: "đẹp" }), anh(5, "A", 0), anh(6, "B", 0)], chiAnh);
    assert.deepEqual(
      k.map((x) => (x.loai === "album" ? x.tin.map((t) => t.id) : x.tin.id)),
      [[2, 3, 1], 4, 5, 6],
    );
  });

  it("ảnh có chú thích hoặc là tin trả lời không gộp; người gửi khác không gộp", () => {
    const k = gopAlbumAnh([anh(1, "A", 0), anh(2, "A", 1, { content: "chú thích [gửi kèm 1 ảnh]" }), anh(3, "A", 2, { trichDan: { ten: "x", chu: "y", laBot: false } }), anh(4, "A", 3, { senderName: "Hải" })], chiAnh);
    assert.equal(k.filter((x) => x.loai === "album").length, 0);
  });
});

describe("định dạng thời lượng / cỡ tệp / màu tệp", () => {
  it("thời lượng như Zalo", () => {
    assert.equal(thoiLuong(33_000), "00:33");
    assert.equal(thoiLuong(3_725_000), "1:02:05");
    assert.equal(thoiLuong(null), null);
    assert.equal(thoiLuong(0), null);
  });
  it("cỡ tệp", () => {
    assert.equal(coTep(500), "500 B");
    assert.equal(coTep(1536), "1,5 KB");
    assert.equal(coTep(25 * 1024 * 1024), "25 MB");
    assert.equal(coTep(null), null);
  });
  it("màu theo đuôi, đuôi lạ ra xám", () => {
    assert.equal(mauTep("PDF"), "#e5383b");
    assert.equal(mauTep("xyz"), "#7589a3");
  });
});

describe("spanTuKieuChu: chỉ nhận đúng mã Zalo", () => {
  it("đọc mã hợp lệ, bỏ mã lạ / màu sai / vị trí ngoài chữ", () => {
    const s = spanTuKieuChu(
      [
        { start: 0, len: 3, st: "b,c_db342e,f_18" },
        { start: 0, len: 3, st: "c_red;background:url(x)" },
        { start: 50, len: 3, st: "b" },
        { start: 4, len: 2, st: "lst_1,ind_20" },
      ],
      10,
    );
    assert.equal(s.length, 2);
    assert.deepEqual([s[0]!.bold, s[0]!.color, s[0]!.size], [true, "#db342e", "big"]);
    assert.deepEqual([s[1]!.list, s[1]!.indent], ["bullet", 2]);
    assert.deepEqual(spanTuKieuChu("hỏng", 10), []);
  });
});
