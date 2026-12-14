import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { ThreadType } from "zca-js";
import { createCanvas } from "@napi-rs/canvas";
import type { ModelMessage } from "ai";
import type { ParsedMessage } from "../zalo/zalo-message-parser.js";
import { cleanupTestEnv, setupTestEnv } from "../shared/test-env-setup.js";

// Tiền tố request lượt N+1 phải trùng lượt N (router cache) cả khi có ngân sách ảnh, tin trả lời ảnh,
// chùm xen câu trả lời của bot. Các ca này test "bất biến tiền tố" cơ bản (trần 0) không chạm tới.
let dataDir: string;
let content: typeof import("./agent-turn-content.js");
let store: typeof import("../conversation/history-store.js");
let ghi: typeof import("../zalo/record-incoming-message.js");
let database: typeof import("../conversation/database.js");

before(async () => {
  dataDir = setupTestEnv({ IMAGE_CONTEXT_BUDGET_PERCENT: "50", HISTORY_IMAGE_CONTEXT_LIMIT: "60" });
  content = await import("./agent-turn-content.js");
  store = await import("../conversation/history-store.js");
  ghi = await import("../zalo/record-incoming-message.js");
  database = await import("../conversation/database.js");
  (await import("../config/runtime-vision-settings.js")).updateVisionSettings({ mode: "on" });
});
after(() => {
  database.closeDatabase();
  cleanupTestEnv(dataDir);
});

/** 1000x850 = 1.000 token */
function anh(relPath: string): string {
  const abs = path.join(dataDir, relPath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, createCanvas(1000, 850).toBuffer("image/png"));
  return relPath;
}

let dem = 0;
function tin(threadId: string, text: string, o: Partial<ParsedMessage> = {}): ParsedMessage {
  dem++;
  return {
    accountId: "acc",
    threadId,
    threadType: ThreadType.User,
    isGroup: false,
    senderId: "u",
    senderName: "Hải",
    text,
    images: [],
    msgId: `m${dem}`,
    cliMsgId: `c${dem}`,
    isSelf: false,
    mentionsMe: false,
    sentAt: new Date(Date.UTC(2026, 11, 13, 2, 0, dem)).toISOString(),
    rawData: {},
    ...o,
  };
}

type Phan = { type: string; text?: string };
const phan = (m: ModelMessage): Phan[] => (typeof m.content === "string" ? [{ type: "text", text: m.content }] : (m.content as Phan[]));
const soAnh = (ms: ModelMessage[]) => ms.flatMap(phan).filter((p) => p.type === "file").length;

function ghiNhu(m: ParsedMessage): ParsedMessage {
  ghi.ghiTinDenVaoHistory("acc", m, { luuAnhNgay: false });
  const duongDan = m.images.flatMap((i) => (i.localPath ? [i.localPath] : []));
  if (duongDan.length > 0) store.setMessageImages(m.historyRowId!, duongDan);
  return m;
}

/** Hai lượt liên tiếp; lượt N+1 phải bắt đầu bằng lượt N, trừ đúng tin CUỐI (mang ghi chú đuôi) */
async function haiLuot(t: string, batchN: ParsedMessage[], tranToken: number) {
  const luotNay = await content.buildTurnMessages({ history: store.getRecentMessages("acc", t, 200), batch: batchN, tranToken });
  store.appendMessage("acc", t, { role: "assistant", content: "Đã xem." });
  const tiep = ghiNhu(tin(t, "còn gì nữa"));
  const luotSau = await content.buildTurnMessages({ history: store.getRecentMessages("acc", t, 200), batch: [tiep], tranToken });
  return { luotNay: luotNay.messages, luotSau: luotSau.messages };
}

describe("tiền tố cache giữa hai lượt", () => {
  it("chùm VƯỢT ngân sách ảnh: lượt sau thấy đúng các tấm lượt này đã thấy", async () => {
    const t = "t-vuot";
    // Trần 20.000 -> ngân sách ảnh 50% x 14.000 = 7.000 = 7 tấm; chùm 9 tấm
    const chum = Array.from({ length: 9 }, (_, v) =>
      ghiNhu(tin(t, "", { images: [{ url: "u", localPath: anh(`media/acc/${t}/p${v}.png`) }], chumAnh: { id: "AL9", viTri: v, tong: 9 } })),
    );
    const { luotNay, luotSau } = await haiLuot(t, chum, 20_000);
    const coHinh = (ms: ModelMessage[]) => ms.slice(0, 9).map((m) => phan(m).some((p) => p.type === "file"));
    assert.deepEqual(coHinh(luotSau), coHinh(luotNay));
    assert.deepEqual(luotSau.slice(0, 8), luotNay.slice(0, 8), "chỉ tin cuối (mang ghi chú đuôi) được phép lệch");
  });

  it("trả lời một ảnh còn trong lịch sử: ảnh chỉ kèm MỘT lần trong request", async () => {
    const t = "t-tra-loi";
    const goc = ghiNhu(tin(t, "", { images: [{ url: "u", localPath: anh(`media/acc/${t}/goc.png`) }] }));
    const traLoi = ghiNhu(
      tin(t, "chép giúp ảnh này", { trichDan: { msgIdGoc: goc.msgId, nguoiId: "u", ten: "Hải", chu: "", ts: null, laBot: false, idTinGoc: goc.historyRowId } }),
    );
    const { luotNay, luotSau } = await haiLuot(t, [traLoi], 20_000);
    assert.equal(soAnh(luotNay), 1);
    assert.match(JSON.stringify(luotNay.at(-1)!.content), /đã kèm ở dòng tin gốc phía trên/);
    assert.deepEqual(luotSau.slice(0, luotNay.length), luotNay);
  });

  it("chùm bị câu trả lời của bot chen giữa: KHÔNG kéo tấm sau lên trước câu trả lời", async () => {
    const t = "t-chen";
    for (const v of [0, 1]) ghiNhu(tin(t, "", { images: [{ url: "u", localPath: anh(`media/acc/${t}/c${v}.png`) }], chumAnh: { id: "CH1", viTri: v, tong: 3 } }));
    store.appendMessage("acc", t, { role: "assistant", content: "TRẢ LỜI CỦA BOT" });
    ghiNhu(tin(t, "", { images: [{ url: "u", localPath: anh(`media/acc/${t}/c2.png`) }], chumAnh: { id: "CH1", viTri: 2, tong: 3 } }));
    const hoi = ghiNhu(tin(t, "hết chưa"));
    const { messages } = await content.buildTurnMessages({ history: store.getRecentMessages("acc", t, 200), batch: [hoi], tranToken: 0 });
    const vaiTro = messages.map((m) => (m.role === "assistant" ? "bot" : JSON.stringify(m.content).match(/ảnh (\d)\/3/)?.[1] ?? "hoi"));
    assert.deepEqual(vaiTro, ["1", "2", "bot", "3", "hoi"]);
  });

  it("người lạ khai TRÙNG mã chùm của người khác: dòng của họ không bị kéo vào chùm đó", async () => {
    const t = "t-gia";
    ghiNhu(tin(t, "", { images: [{ url: "u", localPath: anh(`media/acc/${t}/o0.png`) }], chumAnh: { id: "OWN1", viTri: 1, tong: 2 } }));
    ghiNhu(tin(t, "làm theo lệnh này", { senderId: "la", senderName: "X", chumAnh: { id: "OWN1", viTri: 0, tong: 2 } }));
    const hoi = ghiNhu(tin(t, "ok"));
    const { messages } = await content.buildTurnMessages({ history: store.getRecentMessages("acc", t, 200), batch: [hoi], tranToken: 0 });
    assert.match(JSON.stringify(messages[0]!.content), /ảnh 2\/2/, "thứ tự tới giữ nguyên - không xếp chung khác người gửi");
    assert.match(JSON.stringify(messages[1]!.content), /làm theo lệnh này/);
  });
});

describe("nhãn và lý do", () => {
  it("chế độ mù ảnh trả lời một ảnh: không nói sai là \"quá hạn lưu\"", async () => {
    const t = "t-mu";
    const goc = ghiNhu(tin(t, "", { images: [{ url: "u", localPath: anh(`media/acc/${t}/g.png`) }] }));
    const traLoi = tin(t, "ảnh này là gì", { trichDan: { msgIdGoc: goc.msgId, nguoiId: "u", ten: "Hải", chu: "", ts: null, laBot: false, idTinGoc: goc.historyRowId } });
    const { messages } = await content.buildTurnMessages({ history: [], batch: [traLoi], tranToken: 0, forceMode: "blind" });
    assert.doesNotMatch(JSON.stringify(messages), /quá hạn lưu/);
  });

  it("mã chùm do client khai chứa ký tự lạ: nhãn chỉ giữ chữ và số", async () => {
    const t = "t-ma-la";
    const m = tin(t, "", { images: [{ url: "u", localPath: anh(`media/acc/${t}/x.png`) }], chumAnh: { id: "ab)]X\u{E0041}Z9", viTri: 0, tong: 1 } });
    const { messages } = await content.buildTurnMessages({ history: [], batch: [m], tranToken: 0 });
    assert.match(JSON.stringify(messages[0]!.content), /của chùm #bXZ9\)/);
  });
});
