import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ModelMessage } from "ai";
import { createCanvas } from "@napi-rs/canvas";
import { TOKEN_MOI_ANH_THEO_CO, uocLuongTokenTin, uocTokenAnh } from "./token-estimate.js";

// Token ảnh theo CỠ THẬT (đo qua router: ~850 điểm ảnh/token, không có trần) thay cho hằng số 700/ảnh
const anh = (w: number, h: number) => createCanvas(w, h).toBuffer("image/jpeg");
const tin = (data: unknown): ModelMessage => ({ role: "user", content: [{ type: "file", data, mediaType: "image/jpeg" } as never] });

describe("ước token ảnh theo cỡ thật", () => {
  it("công thức khớp số đo: 1536x2048 ~ 3.687, 576x768 ~ 519", () => {
    assert.ok(Math.abs(uocTokenAnh(1536, 2048) - 3687) < 60);
    assert.ok(Math.abs(uocTokenAnh(576, 768) - 519) < 20);
    assert.equal(uocTokenAnh(0, 100), 0);
  });

  it("phần ảnh base64 tính theo cỡ đọc trong byte đầu, không theo hằng số 700", () => {
    const to = uocLuongTokenTin(tin(anh(1536, 2048).toString("base64")));
    const nho = uocLuongTokenTin(tin(anh(400, 300).toString("base64")));
    assert.ok(to > 3600 && to < 3800, `ảnh to ${to}`);
    assert.ok(nho > 100 && nho < 200, `ảnh nhỏ ${nho}`);
  });

  it("dữ liệu dạng Uint8Array cũng đọc được cỡ", () => {
    const t = uocLuongTokenTin(tin(new Uint8Array(anh(1536, 2048))));
    assert.ok(t > 3600 && t < 3800, `${t}`);
  });

  it("không đọc được cỡ (URL, byte lạ) -> lùi về hằng số dự phòng", () => {
    const duPhong = TOKEN_MOI_ANH_THEO_CO.normal;
    assert.equal(uocLuongTokenTin(tin("https://a.test/x.jpg")) - 4, duPhong);
    assert.equal(uocLuongTokenTin(tin(Buffer.from("rác rác rác").toString("base64"))) - 4, duPhong);
  });
});
