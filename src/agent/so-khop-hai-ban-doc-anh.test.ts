import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { soKhopHaiBanDoc } from "./so-khop-hai-ban-doc-anh.js";

describe("soKhopHaiBanDoc", () => {
  it("hai bản khớp: giữ nguyên bản A, không đánh dấu", () => {
    const a = "41 | Phạm Minh Khang | 0912000141\n42 | Phạm Gia Huy | 0912000141";
    assert.deepEqual(soKhopHaiBanDoc(a, a), { chu: a, soChoLech: 0, lechNhieu: false });
  });

  it("chữ hiếm hai model đọc khác nhau -> ghi cả hai kèm (?) đúng chỗ (ca thật: Tĩnh/Tịnh, Nhu/Như)", () => {
    const a = "28 | Nguyễn Thị ngân | Như Hiền Trí\nHĐ Tịnh Nhẫn Hạnh";
    const b = "28 | Nguyễn Thị ngân | Nhu Hiền Trí\nHĐ Tĩnh Nhẫn Hạnh";
    const kq = soKhopHaiBanDoc(a, b);
    assert.equal(kq.chu, "28 | Nguyễn Thị ngân | Như/Nhu(?) Hiền Trí\nHĐ Tịnh/Tĩnh(?) Nhẫn Hạnh");
    assert.equal(kq.soChoLech, 2);
    assert.equal(kq.lechNhieu, false);
  });

  it("hoa thường khác nhau cũng là lệch (người ta chép đi dùng)", () => {
    assert.equal(soKhopHaiBanDoc("Nguyễn Thị ngân", "Nguyễn Thị Ngân").chu, "Nguyễn Thị ngân/Ngân(?)");
  });

  it("hai model trình bày bảng khác nhau (dấu | , xuống dòng) không bị tính là lệch", () => {
    const a = "STT | Tên | Năm Sinh\n26 | Trần Tiến Dũng | 2015";
    const b = "STT Tên Năm Sinh 26 - Trần Tiến Dũng - 2015";
    assert.deepEqual(soKhopHaiBanDoc(a, b), { chu: a, soChoLech: 0, lechNhieu: false });
  });

  it("bản kia đọc thêm chữ / thiếu chữ -> đánh dấu chỗ đó", () => {
    assert.equal(soKhopHaiBanDoc("Lê Thị Thanh 1970", "Lê Thị Thanh Nữ 1970").chu, "Lê Thị Thanh [bản kia có thêm: Nữ](?) 1970");
    assert.equal(soKhopHaiBanDoc("Lê Thị Thanh Nữ 1970", "Lê Thị Thanh 1970").chu, "Lê Thị Thanh Nữ(?) 1970");
  });

  it("hai bản khác hẳn nhau -> lechNhieu (đánh dấu từng chữ không còn ý nghĩa)", () => {
    assert.equal(soKhopHaiBanDoc("một hai ba bốn năm sáu", "bảy tám chín mười").lechNhieu, true);
  });

  it("bản quá dài thì không so (bảng LCS n*m) - trả bản A, báo lechNhieu", () => {
    const dai = Array.from({ length: 2600 }, (_, i) => `t${i}`).join(" ");
    const kq = soKhopHaiBanDoc(dai, dai);
    assert.equal(kq.lechNhieu, true);
    assert.equal(kq.chu, dai);
  });
});
