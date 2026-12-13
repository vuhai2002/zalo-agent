import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hienThiSangJson, hienThiTuJson } from "./hien-thi-json.js";

const CDN = "https://f21-zpc.zdn.vn/jpg/a.jpg";

describe("cột messages.hien_thi: đọc lại qua cùng các cửa của lúc ghi", () => {
  it("dòng hợp lệ đọc lại y nguyên", () => {
    const h = {
      anh: [{ url: CDN, rong: 10, cao: 20 }],
      tep: [{ ten: "a.pdf", duoi: "pdf", coByte: 12 }],
      link: { url: "https://vnexpress.net/a", tieuDe: "T", moTa: null, tenMien: "vnexpress.net", anh: CDN },
    };
    assert.deepEqual(hienThiTuJson(hienThiSangJson(h)), h);
  });

  it("dòng sửa tay / ghi trước khi có cửa: link ảnh máy chủ lạ, link javascript:, tên miền giả bị bỏ / sửa", () => {
    const h = hienThiTuJson(
      JSON.stringify({
        anh: [{ url: "https://evil.example/track.jpg" }, { url: CDN }],
        video: { thoiLuongMs: 1000, anhBia: "http://f.zdn.vn/khong-https.jpg" },
        link: { url: "https://evil.example/login", tenMien: "vietcombank.com.vn", anh: "https://evil.example/t.jpg" },
        danhThiep: { ten: "A", anh: "javascript:alert(1)", sdt: "<b>" },
      }),
    );
    assert.deepEqual(h?.anh, [{ url: CDN, rong: null, cao: null }]);
    assert.equal(h?.video?.anhBia, null);
    assert.deepEqual(h?.link, { url: "https://evil.example/login", tieuDe: null, moTa: null, tenMien: "evil.example", anh: null });
    assert.deepEqual(h?.danhThiep, { ten: "A", anh: null, sdt: null });
    assert.equal(hienThiTuJson(JSON.stringify({ link: { url: "javascript:alert(1)" } })), undefined);
  });

  it("dòng hỏng coi như không có, không ném", () => {
    for (const raw of [null, "", "{hỏng", "[]", "1", '{"anh":"x"}']) assert.equal(hienThiTuJson(raw), undefined, String(raw));
  });
});
