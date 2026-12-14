import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { ThreadType } from "zca-js";
import { doiChoSoLuong } from "../shared/doi-cho-den-khi.js";
import { cleanupTestEnv, setupTestEnv } from "../shared/test-env-setup.js";
import type { ParsedMessage } from "../zalo/zalo-message-parser.js";

// Bộ gộp với chùm ảnh: Zalo gửi chùm N ảnh thành N tin rải ra (archive p99 24s), lệch thứ tự.
let dataDir: string;
let batcher: typeof import("./message-batcher.js");
const CHO_CHUM_MS = 400;

before(async () => {
  dataDir = setupTestEnv({ ALBUM_WAIT_MS: String(CHO_CHUM_MS) });
  batcher = await import("./message-batcher.js");
});

after(async () => {
  batcher.clearPendingBatches();
  (await import("../conversation/database.js")).closeDatabase();
  cleanupTestEnv(dataDir);
});

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function tin(id: string, chum?: { id: string; viTri: number; tong: number }): ParsedMessage {
  return {
    accountId: "acc",
    threadId: "t",
    threadType: ThreadType.User,
    isGroup: false,
    senderId: "u",
    senderName: "Người dùng",
    text: chum ? "" : id,
    images: chum ? [{ url: `https://a.test/${id}.jpg` }] : [],
    msgId: id,
    cliMsgId: id,
    isSelf: false,
    mentionsMe: false,
    sentAt: new Date().toISOString(),
    ...(chum ? { chumAnh: chum } : {}),
    rawData: {},
  };
}

/** 0..n-1 xáo trộn cố định (không ngẫu nhiên để test tất định) */
const xao = (n: number) => Array.from({ length: n }, (_, i) => (i * 17) % n);

describe("bộ gộp tin - chùm ảnh", () => {
  it("chùm 50 tấm tới lệch thứ tự, có quãng nghỉ dài hơn nhịp gộp -> MỘT lượt đủ 50 tấm", async () => {
    const batches: ParsedMessage[][] = [];
    const handler = async (b: ParsedMessage[]) => void batches.push(b);
    const thuTu = xao(50);
    for (const i of thuTu.slice(0, 25)) batcher.enqueueMessage("k-chum50", tin(`a${i}`, { id: "C1", viTri: i, tong: 50 }), handler, 30);
    await sleep(150); // > nhịp gộp 30ms: bản cũ chốt nửa đầu ở đây
    assert.equal(batches.length, 0, "chùm chưa đủ thì chưa được chốt");
    for (const i of thuTu.slice(25)) batcher.enqueueMessage("k-chum50", tin(`a${i}`, { id: "C1", viTri: i, tong: 50 }), handler, 30);
    await doiChoSoLuong(() => batches.length, 1, { moTa: "số lượt" });
    assert.equal(batches[0]!.length, 50, "đủ 50 tấm, không tấm nào bị trần 32 cắt");
  });

  it("chùm thiếu tấm: chốt sau khi chờ đủ thời gian chờ chùm, không treo mãi", async () => {
    const batches: ParsedMessage[][] = [];
    const handler = async (b: ParsedMessage[]) => void batches.push(b);
    for (let i = 0; i < 5; i++) batcher.enqueueMessage("k-thieu", tin(`b${i}`, { id: "C2", viTri: i, tong: 6 }), handler, 30);
    await sleep(150);
    assert.equal(batches.length, 0, "còn thiếu tấm thì chờ thêm, không chốt theo nhịp 30ms");
    await doiChoSoLuong(() => batches.length, 1, { moTa: "số lượt", tranMs: 5000 });
    assert.equal(batches[0]!.length, 5);
  });

  it("chùm 50 ảnh rồi câu hỏi: câu hỏi KHÔNG bị trần 32 bỏ", async () => {
    const batches: ParsedMessage[][] = [];
    const handler = async (b: ParsedMessage[]) => void batches.push(b);
    for (let i = 0; i < 50; i++) batcher.enqueueMessage("k-hoi", tin(`c${i}`, { id: "C3", viTri: i, tong: 50 }), handler, 30);
    assert.equal(batcher.enqueueMessage("k-hoi", tin("chép giúp ảnh số 37"), handler, 30), true);
    await doiChoSoLuong(() => batches.length, 1, { moTa: "số lượt" });
    assert.equal(batches[0]!.length, 51);
    assert.equal(batches[0]!.at(-1)!.text, "chép giúp ảnh số 37");
  });

  it("hai chùm liền nhau trong một nhịp -> một lượt đọc cả hai", async () => {
    const batches: ParsedMessage[][] = [];
    const handler = async (b: ParsedMessage[]) => void batches.push(b);
    for (let i = 0; i < 12; i++) batcher.enqueueMessage("k-hai", tin(`d${i}`, { id: "A", viTri: i, tong: 12 }), handler, 30);
    for (let i = 0; i < 8; i++) batcher.enqueueMessage("k-hai", tin(`e${i}`, { id: "B", viTri: i, tong: 8 }), handler, 30);
    await doiChoSoLuong(() => batches.length, 1, { moTa: "số lượt" });
    assert.equal(batches[0]!.length, 20);
  });

  it("tin THƯỜNG vẫn chạm trần 32 như cũ - nới trần chỉ cho tấm của chùm", async () => {
    const batches: ParsedMessage[][] = [];
    const handler = async (b: ParsedMessage[]) => void batches.push(b);
    const nhan = Array.from({ length: 40 }, (_, i) => batcher.enqueueMessage("k-thuong", tin(`f${i}`), handler, 30));
    assert.equal(nhan.filter(Boolean).length, batcher.TRAN_TIN_DON);
    await doiChoSoLuong(() => batches.length, 1, { moTa: "số lượt" });
  });

  it("đã đủ 32 tin chữ rồi mới gửi chùm: tấm của chùm vẫn được nhận", async () => {
    const batches: ParsedMessage[][] = [];
    const handler = async (b: ParsedMessage[]) => void batches.push(b);
    for (let i = 0; i < batcher.TRAN_TIN_DON; i++) batcher.enqueueMessage("k-sau-chu", tin(`h${i}`), handler, 30);
    const nhan = Array.from({ length: 5 }, (_, i) => batcher.enqueueMessage("k-sau-chu", tin(`k${i}`, { id: "E", viTri: i, tong: 5 }), handler, 30));
    assert.deepEqual(nhan, [true, true, true, true, true]);
    await doiChoSoLuong(() => batches.length, 1, { moTa: "số lượt" });
    assert.equal(batches[0]!.length, batcher.TRAN_TIN_DON + 5);
  });

  it("conChumChuaDu: tin trùng vị trí không tính hai lần", () => {
    const hai = [tin("g0", { id: "D", viTri: 0, tong: 2 }), tin("g0b", { id: "D", viTri: 0, tong: 2 })];
    assert.equal(batcher.conChumChuaDu(hai), true);
    assert.equal(batcher.conChumChuaDu([...hai, tin("g1", { id: "D", viTri: 1, tong: 2 })]), false);
    assert.equal(batcher.conChumChuaDu([tin("chu")]), false);
  });

  it("tấm chùm KHÔNG vào hàng chờ (nhóm bắt @mention, chỉ tấm có chú thích @ được trả lời) vẫn được tính: không chờ oan", async () => {
    const batches: ParsedMessage[][] = [];
    const handler = async (b: ParsedMessage[]) => void batches.push(b);
    // 3 tấm khác chỉ ghi thụ động - router báo vào sổ
    for (const v of [0, 1, 2]) batcher.ghiNhanTamChum("k-chum-mention", tin(`m${v}`, { id: "CM", viTri: v, tong: 4 }));
    const batDau = Date.now();
    batcher.enqueueMessage("k-chum-mention", tin("m3", { id: "CM", viTri: 3, tong: 4 }), handler, 30);
    await doiChoSoLuong(() => batches.length, 1, { moTa: "số lượt" });
    assert.ok(Date.now() - batDau < CHO_CHUM_MS, "chùm đã đủ tấm thì chốt theo nhịp gộp thường");
  });

  it("tấm có @ tới TRƯỚC, các tấm thụ động tới sau làm chùm đủ: chốt theo nhịp gộp thường, không chờ oan", async () => {
    const batches: ParsedMessage[][] = [];
    const handler = async (b: ParsedMessage[]) => void batches.push(b);
    const batDau = Date.now();
    batcher.enqueueMessage("k-chum-at-truoc", tin("a3", { id: "CA", viTri: 3, tong: 4 }), handler, 30);
    for (const v of [0, 1, 2]) batcher.ghiNhanTamChum("k-chum-at-truoc", tin(`a${v}`, { id: "CA", viTri: v, tong: 4 }));
    await doiChoSoLuong(() => batches.length, 1, { moTa: "số lượt" });
    assert.ok(Date.now() - batDau < CHO_CHUM_MS, "chùm đã đủ tấm thì không còn chờ ALBUM_WAIT_MS");
  });

  it("tấm thụ động tới mà chùm VẪN chưa đủ: vẫn chờ dài như cũ", async () => {
    const batches: ParsedMessage[][] = [];
    const handler = async (b: ParsedMessage[]) => void batches.push(b);
    batcher.enqueueMessage("k-chum-thieu", tin("b3", { id: "CB", viTri: 3, tong: 4 }), handler, 30);
    batcher.ghiNhanTamChum("k-chum-thieu", tin("b0", { id: "CB", viTri: 0, tong: 4 }));
    await sleep(150);
    assert.equal(batches.length, 0, "còn thiếu 2 tấm thì chưa chốt");
    batcher.clearPendingBatches();
  });

  it("trần tuyệt đối 120 tin mỗi batch, kể cả tấm chùm", async () => {
    assert.equal(batcher.TRAN_CUNG_BATCH, 120);
    let nhan = 0;
    const handler = async () => {};
    for (let i = 0; i < 130; i++) if (batcher.enqueueMessage("k-tran-cung", tin(`c${i}`, { id: `T${Math.floor(i / 50)}`, viTri: i % 50, tong: 50 }), handler, 60_000)) nhan++;
    batcher.clearPendingBatches();
    assert.equal(nhan, 120);
  });
});
