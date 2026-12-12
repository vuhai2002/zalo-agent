import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { dungKetQuaNghe, type DuLieuNghe } from "./dung-ket-qua-nghe.js";

const D: DuLieuNghe = { nguon: "Link video", nhan: "Lời thoại, dài 01:05", chu: "câu một. câu hai.", doanHong: 0, tuKyTu: 0, tranKyTu: 1000 };

describe("dungKetQuaNghe", () => {
  it("phần đầu (vùng tin cậy) có nguồn + thời lượng + lời nhắc máy chép có thể sai; bản chép trong nonce", () => {
    const kq = dungKetQuaNghe(D);
    const [dau, ...con] = kq.split("<noi_dung_ngoai_");
    assert.match(dau!, /^Link video \| Lời thoại, dài 01:05/);
    assert.match(dau!, /có thể sai/);
    assert.ok(!dau!.includes("câu một"), "bản chép không được nằm ở vùng tin cậy");
    assert.match(con.join(""), /câu một\. câu hai\./);
  });

  it("đoạn hỏng: cảnh báo ở ĐẦU (kết quả dài bị chia, để cuối là model không đọc tới)", () => {
    const kq = dungKetQuaNghe({ ...D, doanHong: 2 });
    assert.ok(kq.indexOf("2 đoạn không chép được") < kq.indexOf("<noi_dung_ngoai_"));
  });

  it("bản chép rỗng: nói thẳng không nghe thấy lời, không có khối nonce rỗng", () => {
    const kq = dungKetQuaNghe({ ...D, chu: "   " });
    assert.match(kq, /Không nghe thấy lời nói nào/);
    assert.ok(!kq.includes("<noi_dung_ngoai_"));
  });

  it("chia trang theo tuKyTu và không xẻ đôi emoji ở biên", () => {
    const chu = "a".repeat(9) + "😀" + "b".repeat(20);
    const kq = dungKetQuaNghe({ ...D, chu, tranKyTu: 10 });
    assert.match(kq, /Đọc tiếp: gọi lại nghe_noi_dung với tuKyTu=9/);
    const tiep = dungKetQuaNghe({ ...D, chu, tuKyTu: 9, tranKyTu: 100 });
    assert.match(tiep, /😀b{20}/);
    assert.match(dungKetQuaNghe({ ...D, chu, tuKyTu: 999 }), /Đã hết bản chép/);
  });

  it("nhóm: dòng người gửi; tên tệp chỉ trong nonce", () => {
    const kq = dungKetQuaNghe({ ...D, nguoiGui: "nguoi-hoi", tenTep: "ghi am.m4a" });
    assert.match(kq, /Người gửi: chính người đang hỏi/);
    assert.ok(kq.indexOf("ghi am.m4a") > kq.indexOf("<noi_dung_ngoai_"));
  });
});
