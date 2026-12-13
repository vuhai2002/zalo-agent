import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { setupTestEnv, cleanupTestEnv } from "../../shared/test-env-setup.js";
import { loiCuaTool } from "./tool-failure-result-test-helper.js";

let dataDir = "";
let mod: typeof import("./chep-chu-anh-tool.js");
let history: typeof import("../../conversation/history-store.js");

const PNG = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex");
const NGUOI_DOC = [
  { baseUrl: "https://router.example/v1", apiKey: "k", model: "phu" },
  { baseUrl: "https://router.example/v1", apiKey: "k", model: "chinh" },
];

before(async () => {
  dataDir = setupTestEnv();
  mod = await import("./chep-chu-anh-tool.js");
  history = await import("../../conversation/history-store.js");
});
after(async () => {
  (await import("../../conversation/database.js")).closeDatabase();
  cleanupTestEnv(dataDir);
});

function ctx(threadId: string) {
  const rel = `media/acc-cc/${threadId}/a-0.png`;
  fs.mkdirSync(path.join(dataDir, path.dirname(rel)), { recursive: true });
  fs.writeFileSync(path.join(dataDir, rel), PNG);
  history.appendMessage("acc-cc", threadId, { role: "user", content: "[gửi kèm 1 ảnh]", images: [rel] });
  const message = { accountId: "acc-cc", threadId, senderId: "u1", isGroup: false, images: [] } as never;
  return { api: null, account: { id: "acc-cc" }, message, batch: [message] } as never;
}

const chay = (c: unknown, ban: (string | Error | { text: string; truncated: boolean })[], soNguoi = 2) => {
  const loiDan: string[] = [];
  let i = 0;
  const t = mod.createChepChuAnhTool(c as never, {
    nguoiDoc: async () => NGUOI_DOC.slice(0, soNguoi),
    goi: async (_s, _anh, prompt) => {
      loiDan.push(prompt);
      const b = ban[i++]!;
      if (b instanceof Error) throw b;
      return typeof b === "string" ? { text: b, truncated: false } : b;
    },
  });
  return { kq: (t as any).execute({ anhSo: 1 }, {}) as Promise<unknown>, loiDan };
};

describe("chep_chu_anh", () => {
  it("hai model cùng lời dặn chép; lệch nhau thì kết quả ghi A/B(?) và dặn không tự chọn (ca thật: Tĩnh/Tịnh)", async () => {
    const { kq, loiDan } = chay(ctx("t1"), ["HĐ Tịnh Nhẫn Hạnh | 0912000141", "HĐ Tĩnh Nhẫn Hạnh | 0912000141"]);
    const ra = String(await kq);
    assert.deepEqual(loiDan, [mod.LOI_DAN_CHEP_CHU, mod.LOI_DAN_CHEP_CHU]);
    assert.match(ra, /lệch nhau 1 chỗ/);
    assert.match(ra, /ĐỪNG tự chọn/);
    assert.match(ra, /HĐ Tịnh\/Tĩnh\(\?\) Nhẫn Hạnh \| 0912000141/);
    assert.match(ra, /<noi_dung_ngoai_[0-9a-f]{8}/, "chữ trong ảnh là nội dung của người gửi - bọc nonce");
  });

  it("hai bản khớp -> báo khớp từng chữ, không đánh dấu", async () => {
    const ra = String(await chay(ctx("t2"), ["Lê Thị Thanh 1970", "Lê Thị Thanh 1970"]).kq);
    assert.match(ra, /khớp nhau từng chữ/);
    assert.doesNotMatch(ra, /\(\?\)/);
  });

  it("một model lỗi hoặc bị cắt -> vẫn đưa bản còn lại, nói rõ không so được", async () => {
    assert.match(String(await chay(ctx("t3"), ["Lê Thị Thanh", new Error("503")]).kq), /Chỉ MỘT model đọc được/);
    assert.match(String(await chay(ctx("t4"), ["Lê Thị Thanh", { text: "Lê", truncated: true }]).kq), /Chỉ MỘT model đọc được/);
    assert.match(String(await chay(ctx("t5"), ["Lê Thị Thanh"], 1).kq), /Chỉ MỘT model đọc được/);
  });

  it("cả hai lỗi / không có model đọc ảnh / không có ảnh -> lỗi có đánh dấu, không ném", async () => {
    assert.match(loiCuaTool(await chay(ctx("t6"), [new Error("a"), new Error("b")]).kq), /đang lỗi/);
    assert.match(loiCuaTool(await chay(ctx("t7"), [], 0).kq), /Chưa cấu hình model đọc ảnh/);
    const rong = { api: null, account: { id: "acc-cc" }, message: { accountId: "acc-cc", threadId: "trong", images: [] }, batch: [] };
    assert.match(loiCuaTool(await chay(rong, ["x", "x"]).kq), /Không có ảnh nào/);
  });

  it("hai bản lệch quá nhiều -> đưa bản đầu, dặn người dùng soát toàn bộ", async () => {
    const ra = String(await chay(ctx("t8"), ["một hai ba bốn năm sáu", "bảy tám chín mười"]).kq);
    assert.match(ra, /lệch nhau QUÁ NHIỀU/);
  });
});
