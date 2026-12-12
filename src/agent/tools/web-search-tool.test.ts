import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { cleanupTestEnv, setupTestEnv } from "../../shared/test-env-setup.js";
import { ketQuaThanhCong, loiCuaTool } from "./tool-failure-result-test-helper.js";
import type { TimMotTuKhoa } from "./web-search-tool.js";

/**
 * `web_search` nhận 1-3 từ khóa trong một lần gọi (router khóa gọi tool song song cho
 * dòng GPT-6 - eval thấy model tìm 3 góc bằng 3 bước nối nhau). Bất biến: chạy TUẦN
 * TỰ (Brave miễn phí 1 truy vấn/giây), mỗi từ khóa một khối nonce riêng, từ khóa
 * rỗng kết quả không làm hỏng cả lời gọi.
 */

let dataDir: string;
let mod: typeof import("./web-search-tool.js");

before(async () => {
  dataDir = setupTestEnv();
  mod = await import("./web-search-tool.js");
});

after(async () => {
  (await import("../../conversation/database.js")).closeDatabase();
  cleanupTestEnv(dataDir);
});

const chay = (tim: TimMotTuKhoa, queries: string[]) =>
  (mod.createWebSearchTool(tim) as unknown as { execute: (i: unknown, o: unknown) => Promise<unknown> }).execute(
    { queries },
    { toolCallId: "t", messages: [] },
  );

describe("web_search - nhiều từ khóa một lần gọi", () => {
  it("chạy tuần tự: từ khóa sau chỉ bắt đầu khi từ khóa trước xong", async () => {
    let dangChay = 0;
    let caoNhat = 0;
    const tim: TimMotTuKhoa = async (q) => {
      dangChay++;
      caoNhat = Math.max(caoNhat, dangChay);
      await new Promise((r) => setTimeout(r, 5));
      dangChay--;
      return [{ title: `Bài về ${q}`, url: `https://vd.test/${encodeURIComponent(q)}` }];
    };
    const kq = ketQuaThanhCong(await chay(tim, ["giá vàng", "tỷ giá", "VN-Index"]));
    assert.equal(caoNhat, 1, "không được bắn song song (Brave 1 truy vấn/giây)");
    const nonce = [...kq.matchAll(/<noi_dung_ngoai_([0-9a-f]+) /g)].map((m) => m[1]);
    assert.equal(new Set(nonce).size, 3, "mỗi từ khóa một khối nonce riêng");
    assert.ok(kq.indexOf("Bài về giá vàng") < kq.indexOf("Bài về tỷ giá"));
  });

  it("một từ khóa rỗng kết quả: dòng báo nằm ngoài khối, cả lời gọi vẫn thành công", async () => {
    const tim: TimMotTuKhoa = async (q) => (q === "lạ" ? [] : [{ title: "Có", url: "https://vd.test/a" }]);
    const kq = ketQuaThanhCong(await chay(tim, ["giá vàng", "lạ"]));
    assert.match(kq, /Không tìm thấy kết quả cho "lạ"\.$/);
  });

  it("tất cả rỗng: nhánh hỏng có đánh dấu", async () => {
    assert.match(loiCuaTool(await chay(async () => [], ["a", "b"])), /Không tìm thấy kết quả nào/);
  });

  it("từ khóa trùng / chỉ khoảng trắng: tìm một lần", async () => {
    const goi: string[] = [];
    await chay(async (q) => (goi.push(q), [{ title: "x", url: "https://vd.test" }]), ["giá vàng", " giá vàng ", "   "]);
    assert.deepEqual(goi, ["giá vàng"]);
  });

  it("schema: 1-3 từ khóa", () => {
    const z = (mod.createWebSearchTool(async () => []) as unknown as { inputSchema: { safeParse: (v: unknown) => { success: boolean } } })
      .inputSchema;
    assert.equal(z.safeParse({ queries: [] }).success, false);
    assert.equal(z.safeParse({ queries: ["a", "b", "c", "d"] }).success, false);
    assert.equal(z.safeParse({ queries: ["a"] }).success, true);
  });
});
