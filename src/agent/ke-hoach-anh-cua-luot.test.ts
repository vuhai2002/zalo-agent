import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { lapKeHoachAnh } from "./ke-hoach-anh-cua-luot.js";

// Token theo tên tệp: "x-1000" = 1.000 token; "mat" = tệp đã bị dọn
const token = (p: string) => (p === "mat" ? null : Number(p.split("-")[1]));
const user = (...images: string[]) => ({ role: "user" as const, images });

describe("lập kế hoạch ảnh theo token", () => {
  it("ảnh của lượt lấy trước, từ MỚI về cũ; tấm không vừa là vuot-luot", () => {
    const k = lapKeHoachAnh({ luot: [user("a-600", "b-300", "c-600")], lichSu: [], nganSachToken: 1000, tranAnhLichSu: 10, tokenCua: token });
    assert.deepEqual([...k], [["c-600", "pixel"], ["b-300", "pixel"], ["a-600", "vuot-luot"]]);
  });

  it("chùm vượt ngân sách: lượt sau (các dòng đã thành lịch sử) chọn ĐÚNG tập ảnh lượt này đã gửi", () => {
    const chum = Array.from({ length: 9 }, (_, i) => user(`p${i}-100`));
    const pixel = (k: Map<string, string>) => [...k].filter(([, v]) => v === "pixel").map(([p]) => p).sort();
    const luotNay = lapKeHoachAnh({ luot: chum, lichSu: [], nganSachToken: 700, tranAnhLichSu: 60, tokenCua: token });
    const luotSau = lapKeHoachAnh({ luot: [user()], lichSu: chum, nganSachToken: 700, tranAnhLichSu: 60, tokenCua: token });
    assert.equal(pixel(luotNay).length, 7);
    assert.deepEqual(pixel(luotSau), pixel(luotNay));
  });

  it("lịch sử từ MỚI về cũ và DỪNG ở tấm đầu tiên không vừa - không nhặt tấm cũ nhỏ hơn phía sau", () => {
    const k = lapKeHoachAnh({
      luot: [],
      lichSu: [user("cu-100"), user("giua-900"), user("moi-500")],
      nganSachToken: 1000,
      tranAnhLichSu: 10,
      tokenCua: token,
    });
    assert.equal(k.get("moi-500"), "pixel");
    assert.equal(k.get("giua-900"), "ngoai-ngan-sach");
    assert.equal(k.get("cu-100"), "ngoai-ngan-sach", "tập ảnh có pixel phải là một khoảng liền theo thời gian");
  });

  it("trần số tấm lịch sử; tệp đã dọn là het-han; ảnh trùng chỉ tính một lần", () => {
    const k = lapKeHoachAnh({
      luot: [user("x-10")],
      lichSu: [user("h1-10"), user("mat"), user("h2-10"), user("x-10")],
      nganSachToken: 0,
      tranAnhLichSu: 1,
      tokenCua: token,
    });
    assert.equal(k.get("x-10"), "pixel");
    assert.equal(k.get("h2-10"), "pixel");
    assert.equal(k.get("mat"), "het-han");
    assert.equal(k.get("h1-10"), "ngoai-ngan-sach");
  });

  it("ảnh của tin được trả lời đứng trước ảnh của chính tin và cùng ngân sách của lượt", () => {
    const traLoi = { images: ["rieng-600"], trichDan: { msgIdGoc: "g", nguoiId: "u", ten: "H", chu: "", ts: null, laBot: false, idTinGoc: 1 } };
    const k = lapKeHoachAnh({ luot: [traLoi], lichSu: [], anhTinGoc: () => ["goc-600"], nganSachToken: 1000, tranAnhLichSu: 10, tokenCua: token });
    assert.deepEqual([...k], [["goc-600", "pixel"], ["rieng-600", "vuot-luot"]]);
  });
});
