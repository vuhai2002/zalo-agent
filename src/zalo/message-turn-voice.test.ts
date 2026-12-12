import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { MockLanguageModelV4 } from "ai/test";
import { ThreadType, type API } from "zca-js";
import { cleanupTestEnv, setupTestEnv } from "../shared/test-env-setup.js";
import { thanhKetQuaStream, type KetQuaGenerate } from "../agent/streaming-model-test-helper.js";
import type { AccountConfig } from "../config/account-store.js";
import type { ParsedMessage } from "./zalo-message-parser.js";

/**
 * Tin nhắn thoại đi trọn đường lượt thật (model giả): chép lời TRƯỚC khi dựng
 * nội dung cho model, lời vào dòng lịch sử của chính tin đó, tin thoại chen
 * giữa lượt cũng được chép, và tắt tool `nghe_noi_dung` là không chép.
 */

let dataDir: string;
let processor: typeof import("./message-turn-processor.js");
let kenhMod: typeof import("./kenh-ca-nhan.js");
let ghiTin: typeof import("./record-incoming-message.js");
let batcher: typeof import("../middleware/message-batcher.js");
let accountStore: typeof import("../config/account-store.js");
let historyStore: typeof import("../conversation/history-store.js");
let database: typeof import("../conversation/database.js");
let chepThoai: typeof import("../nghe/chep-loi-tin-thoai-trong-luot.js");

const ACC = "acc-thoai";
const THREAD = "t-thoai";
const THREAD_KEY = `${ACC}:${THREAD}`;

before(async () => {
  dataDir = setupTestEnv();
  processor = await import("./message-turn-processor.js");
  kenhMod = await import("./kenh-ca-nhan.js");
  ghiTin = await import("./record-incoming-message.js");
  batcher = await import("../middleware/message-batcher.js");
  accountStore = await import("../config/account-store.js");
  historyStore = await import("../conversation/history-store.js");
  database = await import("../conversation/database.js");
  chepThoai = await import("../nghe/chep-loi-tin-thoai-trong-luot.js");
  accountStore.createAccount({ id: ACC, label: "Test" });
});

after(() => {
  batcher.clearPendingBatches();
  database.closeDatabase();
  cleanupTestEnv(dataDir);
});

beforeEach(() => {
  batcher.clearPendingBatches();
  database.db.prepare("DELETE FROM messages WHERE thread_id = ?").run(THREAD);
  database.db.prepare("DELETE FROM tep_dinh_kem WHERE thread_id = ?").run(THREAD);
});

const config: AccountConfig = {
  id: ACC,
  label: "Test",
  enabled: true,
  loai: "ca_nhan" as const,
  coBotToken: false,
  agentId: "khong-co-agent-nay",
  allowlist: { mode: "all", userIds: [] },
  groupRequireMention: true,
  respondToGroups: true,
  groupPassiveListen: true,
  autoReactEnabled: false,
  autoReactIcon: "heart",
  typingIndicatorEnabled: false,
  disabledTools: [],
  autoAcceptFriends: false,
  autoAcceptFriendDelayMinutes: 1,
};

const api = {
  getOwnId: () => "self-1",
  sendMessage: async () => ({ msgId: "m-x" }),
  sendTypingEvent: async () => ({}),
  addReaction: async () => ({}),
  sendSeenEvent: async () => ({}),
} as unknown as API;

/** Tin thoại đã qua bước nhận của router: ghi lịch sử + dòng tep_dinh_kem */
function tinThoaiDaNhan(msgId: string): ParsedMessage {
  const msg: ParsedMessage = {
    accountId: ACC,
    threadId: THREAD,
    threadType: ThreadType.User,
    isGroup: false,
    senderId: "u-hai",
    senderName: "Hải",
    text: "",
    images: [],
    files: [{ href: `https://voice.zdn.vn/${msgId}.amr`, ten: "tin-nhan-thoai.aac", duoiKhai: "aac", coKhai: null, loai: "thoai" }],
    msgId,
    cliMsgId: `c-${msgId}`,
    isSelf: false,
    mentionsMe: false,
    sentAt: new Date().toISOString(),
    rawData: { msgId, cliMsgId: `c-${msgId}`, uidFrom: "u-hai", idTo: "self-1" },
  };
  ghiTin.ghiTinDenVaoHistory(ACC, msg, { luuAnhNgay: false });
  return msg;
}

const traLoi = (text: string) => ({
  content: [{ type: "text" as const, text }],
  finishReason: "stop" as const,
  usage: { inputTokens: { total: 60, noCache: 60, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 15, text: 15, reasoning: 0 } },
  warnings: [],
});

function modelGhiPrompt(prompts: string[]) {
  return new MockLanguageModelV4({
    doStream: async ({ prompt }) => {
      prompts.push(JSON.stringify(prompt));
      return thanhKetQuaStream(traLoi("ok") as unknown as KetQuaGenerate);
    },
  });
}

/** Chép thật (đúng hàm lượt dùng) nhưng layLoi giả theo href - không chạm mạng */
const chepGia = (loiTheoMsg: Record<string, string>) => (b: ParsedMessage[]) =>
  chepThoai.chepLoiTinThoaiTrongLuot(ACC, b, {
    duocNghe: () => true,
    hanMs: () => 60_000,
    layLoi: async (tepId) => {
      const href = database.db.prepare("SELECT href FROM tep_dinh_kem WHERE id = ?").get(tepId) as { href: string };
      const id = /\/([^/]+)\.amr$/.exec(href.href)![1]!;
      return { ok: true, chu: loiTheoMsg[id]!, nhan: "Lời thoại", tongGiay: 6, doanHong: 0 };
    },
    capNhatLichSu: historyStore.capNhatNoiDungTin,
  });

const lichSu = () => historyStore.getRecentMessages(ACC, THREAD, 50).map((m) => m.content);

describe("tin nhắn thoại trong lượt", () => {
  it("model đọc LỜI đã chép (không phải thẻ trống) và lịch sử giữ lời cho lượt sau", async () => {
    const prompts: string[] = [];
    await processor.processBatch(config, kenhMod.kenhCaNhan(api), [tinThoaiDaNhan("v1")], {
      resolveModel: () => modelGhiPrompt(prompts),
      chepLoiThoai: chepGia({ v1: "nhắc anh tám giờ tối gọi cho mẹ" }),
    });
    assert.match(prompts[0]!, /\[tin nhắn thoại 00:06, máy chép lời\] nhắc anh tám giờ tối gọi cho mẹ/);
    assert.ok(lichSu().some((c) => c === "[tin nhắn thoại 00:06, máy chép lời] nhắc anh tám giờ tối gọi cho mẹ"));
  });

  it("tin thoại CHEN giữa lượt cũng được chép trước khi vào ngữ cảnh", async () => {
    const prompts: string[] = [];
    const moDau = tinThoaiDaNhan("v1");
    let nhaKhoa!: () => void;
    void batcher.runOnThreadChain(THREAD_KEY, () => new Promise<void>((r) => (nhaKhoa = r)));
    batcher.enqueueMessage(THREAD_KEY, tinThoaiDaNhan("v2"), async () => {}, 0);
    await new Promise((r) => setTimeout(r, 10));

    await processor.processBatch(config, kenhMod.kenhCaNhan(api), [moDau], {
      resolveModel: () => modelGhiPrompt(prompts),
      chepLoiThoai: chepGia({ v1: "câu đầu", v2: "à quên, đổi sang chín giờ" }),
    });
    nhaKhoa();
    assert.ok(prompts.some((p) => p.includes("à quên, đổi sang chín giờ")), "tin chen thoại phải vào prompt bằng LỜI");
    assert.ok(lichSu().some((c) => c.includes("à quên, đổi sang chín giờ")));
  });

  it("đường THẬT với tool nghe_noi_dung tắt ở account: không tải gì, model được báo là chưa nghe", async () => {
    const prompts: string[] = [];
    await processor.processBatch({ ...config, disabledTools: ["nghe_noi_dung"] }, kenhMod.kenhCaNhan(api), [tinThoaiDaNhan("v3")], {
      resolveModel: () => modelGhiPrompt(prompts),
    });
    assert.match(prompts[0]!, /bot chưa nghe được: tính năng nghe tin thoại đang tắt/);
  });
});
