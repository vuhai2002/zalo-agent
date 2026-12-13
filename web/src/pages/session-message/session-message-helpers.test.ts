import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MessageItem } from "../../dashboard-api-client";
import { coTep, mauTep, thoiLuong } from "./dinh-dang-thoi-luong-co-tep";
import { gopAlbumAnh } from "./gop-album-anh";
import { spanTuKieuChu } from "./zalo-text-style-spans";

const ANH = { url: "https://f.zdn.vn/a.jpg", rong: 10, cao: 10 };
const tin = (id: number, extra: Partial<MessageItem> = {}): MessageItem => ({ id, role: "user", content: "", createdAt: "2026-12-13T03:00:00Z", senderName: "Lan", ...extra });

describe("gopAlbumAnh", () => {
  // Tin ảnh đã qua máy chủ: chuHienThi là chữ đã bóc thẻ (rỗng = không chú thích)
  const anh = (id: number, albumId: string, viTri: number, extra: Partial<MessageItem> = {}) =>
    tin(id, { content: "[gửi kèm 1 ảnh]", chuHienThi: "", senderId: "u-lan", hienThi: { anh: [ANH], album: { id: albumId, viTri, tong: 3 } }, ...extra });

  it("ảnh liền nhau cùng album gộp một khối, xếp theo vị trí; khác album hoặc xen tin chữ thì tách", () => {
    const k = gopAlbumAnh([anh(1, "A", 2), anh(2, "A", 0), anh(3, "A", 1), tin(4, { content: "đẹp" }), anh(5, "A", 0), anh(6, "B", 0)]);
    assert.deepEqual(
      k.map((x) => (x.loai === "album" ? x.tin.map((t) => t.id) : x.tin.id)),
      [[2, 3, 1], 4, 5, 6],
    );
  });

  it("album gồm cả VIDEO gửi cùng lúc (ca rà soát tái hiện: ảnh-video-ảnh từng tách ba khối)", () => {
    const video = tin(2, { content: "[video gửi kèm]", chuHienThi: "", senderId: "u-lan", hienThi: { video: { thoiLuongMs: 1, rong: 1, cao: 1, anhBia: null }, album: { id: "A", viTri: 1, tong: 3 } } });
    const k = gopAlbumAnh([anh(1, "A", 0), video, anh(3, "A", 2)]);
    assert.deepEqual(k.map((x) => (x.loai === "album" ? x.tin.map((t) => t.id) : x.tin.id)), [[1, 2, 3]]);
  });

  it("ảnh có chú thích, là tin trả lời, hoặc của NGƯỜI KHÁC (trùng tên hiển thị) thì không gộp", () => {
    const k = gopAlbumAnh([
      anh(1, "A", 0),
      anh(2, "A", 1, { chuHienThi: "chú thích" }),
      anh(3, "A", 2, { trichDan: { ten: "x", chu: "y", laBot: false } }),
      anh(4, "A", 3, { senderId: "u-khac-cung-ten-lan" }),
    ]);
    assert.equal(k.filter((x) => x.loai === "album").length, 0);
  });

  it("hai người TRÙNG tên hiển thị gửi liền nhau cùng mã album -> không dính lưới (gộp theo senderId)", () => {
    const k = gopAlbumAnh([anh(1, "A", 0), anh(2, "A", 1, { senderId: "u-khac-cung-ten-lan" })]);
    assert.deepEqual(k.map((x) => x.loai), ["tin", "tin"]);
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
