import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ghiChuLuotNhieuTin } from "./ghi-chu-luot-nhieu-tin.js";

describe("ghiChuLuotNhieuTin", () => {
  it("lượt một tin: không có dòng đuôi (ca thường giữ nguyên)", () => {
    assert.equal(ghiChuLuotNhieuTin([{ createdAt: "2026-12-14T16:31:00.000Z" }], "Asia/Ho_Chi_Minh"), null);
    assert.equal(ghiChuLuotNhieuTin([], "Asia/Ho_Chi_Minh"), null);
  });

  it("lượt nhiều tin: nêu số tin và mốc giờ của tin ĐẦU theo múi giờ bot", () => {
    const t = ghiChuLuotNhieuTin(
      [{ createdAt: "2026-12-14T16:31:00.000Z" }, { createdAt: "2026-12-14T16:32:00.000Z" }, {}],
      "Asia/Ho_Chi_Minh",
    );
    assert.ok(t);
    assert.match(t, /3 tin/);
    assert.match(t, /\[14\/12 23:31\]/, "mốc giờ cùng hình dạng header dòng tin");
    assert.match(t, /không chỉ tin cuối/);
  });

  it("tin đầu thiếu giờ: vẫn có dòng, chỉ bỏ phần mốc", () => {
    const t = ghiChuLuotNhieuTin([{}, {}], "Asia/Ho_Chi_Minh");
    assert.ok(t && !t.includes("bắt đầu từ"));
  });
});
