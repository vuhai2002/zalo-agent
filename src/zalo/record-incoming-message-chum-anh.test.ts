import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { ThreadType } from "zca-js";
import { cleanupTestEnv, setupTestEnv } from "../shared/test-env-setup.js";
import type { ParsedMessage } from "./zalo-message-parser.js";

// Lúc NHẬN tin, vị trí trong chùm phải vào DB để dòng lịch sử ở lượt sau mang cùng nhãn "ảnh 3/12"
let dataDir: string;
let ghi: typeof import("./record-incoming-message.js");
let store: typeof import("../conversation/history-store.js");

before(async () => {
  dataDir = setupTestEnv();
  ghi = await import("./record-incoming-message.js");
  store = await import("../conversation/history-store.js");
});
after(async () => {
  (await import("../conversation/database.js")).closeDatabase();
  cleanupTestEnv(dataDir);
});

describe("ghi tin đến - chùm ảnh", () => {
  it("tấm của chùm ghi kèm vị trí; đọc lại từ lịch sử được đúng vị trí", () => {
    const msg: ParsedMessage = {
      accountId: "acc",
      threadId: "t-chum",
      threadType: ThreadType.User,
      isGroup: false,
      senderId: "u",
      senderName: "Hải",
      text: "",
      images: [{ url: "https://photo-stal-1.zdn.vn/a.jpg" }],
      msgId: "m-chum-1",
      cliMsgId: "c1",
      isSelf: false,
      mentionsMe: false,
      sentAt: new Date().toISOString(),
      chumAnh: { id: "G1", viTri: 2, tong: 5 },
      rawData: {},
    };
    ghi.ghiTinDenVaoHistory("acc", msg, { luuAnhNgay: false });
    const [dong] = store.getRecentMessages("acc", "t-chum", 5);
    assert.deepEqual(dong!.chumAnh, { id: "G1", viTri: 2, tong: 5 });
  });
});
