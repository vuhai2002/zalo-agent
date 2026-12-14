import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { cleanupTestEnv, setupTestEnv } from "../../shared/test-env-setup.js";
import type { ToolContext } from "./index.js";

// Danh sách ảnh cho `create_image` (imageIndex 1 = mới nhất) phải theo ĐÚNG thứ tự model thấy.
let dataDir: string;
let store: typeof import("../../conversation/history-store.js");
let chon: typeof import("./chon-anh-cua-luot.js");

before(async () => {
  dataDir = setupTestEnv();
  store = await import("../../conversation/history-store.js");
  chon = await import("./chon-anh-cua-luot.js");
});
after(async () => {
  (await import("../../conversation/database.js")).closeDatabase();
  cleanupTestEnv(dataDir);
});

const ctx = (threadId: string) => ({ account: { id: "acc" }, message: { threadId }, batch: [] }) as unknown as ToolContext;

function ghiTam(threadId: string, viTri: number, tong: number, chum = "C1"): string {
  const duong = `media/acc/${threadId}/v${viTri}.jpg`;
  const id = store.appendMessage("acc", threadId, { role: "user", content: "", senderId: "u", senderName: "Hải", chumAnh: { id: chum, viTri, tong } });
  store.setMessageImages(id, [duong]);
  return duong;
}

describe("collectRecentImagePaths", () => {
  it("chùm tới LỆCH thứ tự: đánh số theo vị trí trong chùm như model thấy, không theo thứ tự tới", () => {
    const t = "t-lech";
    for (const v of [2, 0, 1]) ghiTam(t, v, 3);
    // Model thấy tấm 1/3, 2/3, 3/3 - mới nhất (imageIndex 1) là tấm 3/3
    assert.deepEqual(chon.collectRecentImagePaths(ctx(t)), [`media/acc/${t}/v2.jpg`, `media/acc/${t}/v1.jpg`, `media/acc/${t}/v0.jpg`]);
  });

  it("chùm 12 tấm: tấm đầu vẫn chọn được", () => {
    const t = "t-12";
    for (let v = 0; v < 12; v++) ghiTam(t, v, 12);
    const ds = chon.collectRecentImagePaths(ctx(t));
    assert.equal(ds.length, 12);
    assert.equal(ds[11], `media/acc/${t}/v0.jpg`, "imageIndex 12 = tấm 1/12");
  });
});
