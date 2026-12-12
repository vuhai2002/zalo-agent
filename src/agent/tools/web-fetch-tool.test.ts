import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { cleanupTestEnv, setupTestEnv } from "../../shared/test-env-setup.js";
import { ketQuaThanhCong, loiCuaTool } from "./tool-failure-result-test-helper.js";
import type { DocMotTrang, FetchedPage } from "./web-fetch-tool.js";

/**
 * `web_fetch` nhận nhiều link: router khóa gọi tool song song cho dòng GPT-6 nên
 * "đọc 2-3 trang cùng lúc" chỉ làm được bằng MỘT lời gọi mang nhiều link.
 *
 * Ba bất biến phải giữ: mỗi trang một khối nonce RIÊNG (gộp chung là trang này giả
 * được "hết trang kia"), trang hỏng không làm hỏng cả lời gọi, và tổng chữ có trần.
 * `getTuning` chạm SQLite nên setupTestEnv trước rồi import động.
 */

let dataDir: string;
let mod: typeof import("./web-fetch-tool.js");

before(async () => {
  dataDir = setupTestEnv({ WEB_FETCH_MAX_CHARS: "10000" });
  mod = await import("./web-fetch-tool.js");
});

after(async () => {
  (await import("../../conversation/database.js")).closeDatabase();
  cleanupTestEnv(dataDir);
});

const chay = (docTrang: DocMotTrang, urls: string[]) =>
  (mod.createWebFetchTool(docTrang) as unknown as { execute: (i: unknown, o: unknown) => Promise<unknown> }).execute(
    { urls },
    { toolCallId: "t", messages: [] },
  );

/** Trang giả: chữ dài `n` ký tự, ghi lại mỗi lần được gọi */
function giaLap(trang: Record<string, number | null>) {
  const goi: { url: string; maxChars: number }[] = [];
  const doc: DocMotTrang = async (url, maxChars) => {
    goi.push({ url, maxChars });
    const n = trang[url];
    if (n === null || n === undefined) return null;
    const page: FetchedPage = { text: `[${url}]`.padEnd(n, "x"), title: `Tiêu đề ${url}`, via: "truc-tiep" };
    return page;
  };
  return { goi, doc };
}

const NONCE_RE = /<noi_dung_ngoai_([0-9a-f]+) /g;

describe("web_fetch - nhiều link một lần gọi", () => {
  it("một link: một khối, ngân sách bằng trần như bản cũ", async () => {
    const { goi, doc } = giaLap({ "https://a.vn/1": 500 });
    const kq = ketQuaThanhCong(await chay(doc, ["https://a.vn/1"]));
    assert.equal([...kq.matchAll(NONCE_RE)].length, 1);
    assert.equal(goi[0]!.maxChars, 10000);
  });

  it("ba link, một hỏng: hai khối nonce KHÁC nhau theo đúng thứ tự, dòng hỏng nằm ngoài khối", async () => {
    const { doc } = giaLap({ "https://a.vn/1": 300, "https://b.vn/2": null, "https://c.vn/3": 300 });
    const kq = ketQuaThanhCong(await chay(doc, ["https://a.vn/1", "https://b.vn/2", "https://c.vn/3"]));
    const nonce = [...kq.matchAll(NONCE_RE)].map((m) => m[1]);
    assert.equal(nonce.length, 2);
    assert.notEqual(nonce[0], nonce[1], "mỗi trang phải có ranh giới riêng");
    assert.ok(kq.indexOf("[https://a.vn/1]") < kq.indexOf("Không đọc được trang https://b.vn/2"));
    assert.ok(kq.indexOf("Không đọc được trang https://b.vn/2") < kq.indexOf("[https://c.vn/3]"));
    // Dòng hỏng đứng giữa thẻ đóng của khối 1 và thẻ mở của khối 2
    const dongHong = kq.indexOf("Không đọc được trang https://b.vn/2");
    assert.ok(kq.lastIndexOf(`</noi_dung_ngoai_${nonce[0]}>`, dongHong) > 0);
    assert.ok(kq.indexOf(`<noi_dung_ngoai_${nonce[1]}`) > dongHong);
  });

  it("hỏng hết: nhánh hỏng có đánh dấu (tool-loop-guard thấy được)", async () => {
    const { doc } = giaLap({});
    assert.match(loiCuaTool(await chay(doc, ["https://a.vn/1", "https://b.vn/2"])), /Không đọc được trang nào trong 2 link/);
    assert.match(loiCuaTool(await chay(doc, ["https://a.vn/1"])), /Không đọc được trang https:\/\/a\.vn\/1/);
  });

  it("link trùng chỉ tải một lần", async () => {
    const { goi, doc } = giaLap({ "https://a.vn/1": 100 });
    await chay(doc, ["https://a.vn/1", "https://a.vn/1"]);
    assert.equal(goi.length, 1);
  });

  it("ba trang dài: mỗi trang 2/3 trần (mặc định 10.000, trên mốc 8.000 từng gây lỗi), câu cắt chỉ đường gọi lại riêng link", async () => {
    const urls = [1, 2, 3].map((i) => `https://a.vn/${i}`);
    const { goi, doc } = giaLap(Object.fromEntries(urls.map((u) => [u, 50_000])));
    const kq = ketQuaThanhCong(await chay(doc, urls));
    assert.ok(goi.every((g) => g.maxChars === 6666), "Jina cũng chỉ được xin đúng ngân sách mỗi trang");
    assert.equal(kq.match(/\[\.\.\.đã cắt vì đọc 3 trang cùng lúc - cần phần sau thì gọi lại web_fetch với riêng link này\]/g)?.length, 3);
    for (const u of urls) {
      // Nội dung trang = từ "[url]" tới ngay trước ghi chú cắt: đúng bằng ngân sách
      const dau = kq.indexOf(`[${u}]`);
      const cuoi = kq.indexOf("\n[...đã cắt", dau);
      assert.equal(cuoi - dau, 6666, `trang ${u}`);
    }
  });

  it("một trang dài: câu cắt cũ, ngân sách đủ trần", async () => {
    const { doc } = giaLap({ "https://a.vn/1": 50_000 });
    const kq = ketQuaThanhCong(await chay(doc, ["https://a.vn/1"]));
    assert.match(kq, /\[\.\.\.đã cắt bớt, trang còn dài\]/);
  });

  it("schema từ chối 0 link và quá 3 link", () => {
    const schema = (mod.createWebFetchTool(giaLap({}).doc) as unknown as { inputSchema: { safeParse?: unknown } }).inputSchema;
    const z = schema as unknown as { safeParse: (v: unknown) => { success: boolean } };
    assert.equal(z.safeParse({ urls: [] }).success, false);
    assert.equal(z.safeParse({ urls: Array.from({ length: 4 }, (_, i) => `https://a.vn/${i}`) }).success, false);
    assert.equal(z.safeParse({ urls: ["không phải url"] }).success, false);
    assert.equal(z.safeParse({ urls: ["https://a.vn/1"] }).success, true);
  });
});
