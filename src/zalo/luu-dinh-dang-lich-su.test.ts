import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { ThreadType, type API } from "zca-js";
import { cleanupTestEnv, setupTestEnv } from "../shared/test-env-setup.js";

/**
 * Định dạng chữ đi trọn đường: GỬI/NHẬN -> lưu `messages.dinh_dang` -> lượt sau dựng
 * lại cho model bằng đúng cú pháp bot viết.
 *
 * Ca thật phải chữa: lượt trước bot tô tiêu đề đỏ, nhãn cam; lượt sau được bảo "thêm
 * xanh lá cho đoạn thơ, giữ nguyên màu gốc" thì lịch sử chỉ có chữ trơn - model không
 * cách nào biết màu gốc, người dùng ra lệnh 3 lần.
 */

let dataDir: string;
let deliver: typeof import("./deliver-chat-reply.js");
let history: typeof import("../conversation/history-store.js");
let ghiTinDen: typeof import("./record-incoming-message.js");
let toModel: typeof import("../agent/history-to-model-messages.js");
let sender: typeof import("./send-reply-in-parts.js");
let parser: typeof import("./zalo-message-parser.js");

before(async () => {
  dataDir = setupTestEnv();
  deliver = await import("./deliver-chat-reply.js");
  history = await import("../conversation/history-store.js");
  ghiTinDen = await import("./record-incoming-message.js");
  toModel = await import("../agent/history-to-model-messages.js");
  sender = await import("./send-reply-in-parts.js");
  parser = await import("./zalo-message-parser.js");
});

after(async () => {
  (await import("../conversation/database.js")).closeDatabase();
  cleanupTestEnv(dataDir);
});

const ACC = "acc-dd";

function dich(threadId: string) {
  const api = { sendMessage: async () => ({ msgId: "m" }) } as unknown as API;
  return {
    guiMotDoan: sender.duongGuiZcaJs(api, threadId, ThreadType.User),
    threadKey: `${ACC}:${threadId}`,
    threadId,
    threadType: ThreadType.User,
  };
}

const choModel = (threadId: string) =>
  toModel.historyToModelMessages(history.getRecentMessages(ACC, threadId), 0, () => null, "Asia/Ho_Chi_Minh");

describe("lịch sử giữ định dạng chữ", () => {
  it("bot tô màu -> lượt sau model thấy lại đúng thẻ; cột content vẫn là chữ trơn", async () => {
    const threadId = "t-bot-to-mau";
    await deliver.deliverChatReply(dich(threadId), ACC, threadId, "## Thư mời\n<cam>**Thời gian:**</cam> 9h\n<xanh>*Câu thơ*</xanh>");

    const dong = history.getRecentMessages(ACC, threadId);
    assert.equal(dong[0]!.content, "Thư mời\nThời gian: 9h\nCâu thơ", "content giữ chữ trơn (dashboard, tìm kiếm)");
    assert.equal(choModel(threadId)[0]!.content, "# Thư mời\n<cam>**Thời gian:**</cam> 9h\n<xanh>*Câu thơ*</xanh>");
  });

  it("tin rtf người dùng gửi -> dòng lịch sử cho model có thẻ màu, kể cả khi chữ có khoảng trắng đầu", async () => {
    const threadId = "t-rtf";
    const msg = parser.parseIncomingMessage(ACC, "self", {
      threadId,
      type: ThreadType.User,
      data: {
        msgType: "webchat",
        content: { action: "rtf", title: "  Họp lúc 9h", params: '{"styles":[{"start":2,"len":3,"st":"b,c_db342e"}]}' },
        uidFrom: "u1",
        dName: "Lan",
        msgId: "m-rtf",
        ts: String(Date.parse("2026-12-12T02:00:00Z")),
      },
    });
    ghiTinDen.ghiTinDenVaoHistory(ACC, msg, { luuAnhNgay: false });

    assert.equal(history.getRecentMessages(ACC, threadId)[0]!.content, "Họp lúc 9h");
    const dongLichSu = String(choModel(threadId)[0]!.content);
    assert.match(dongLichSu, /Lan: <do>\*\*Họp\*\*<\/do> lúc 9h$/);
    // Lượt hiện tại render Y HỆT lượt sau (lúc tin đã thành lịch sử) - lệch là tiền tố
    // chung giữa hai request bị cắt tại đó và model thấy một tin hai hình dạng
    assert.equal(await dongCuaLuot([msg]), dongLichSu);
  });

  it("tin không có định dạng: không ghi cột, đọc ra không có trường dinhDang", async () => {
    const threadId = "t-tron";
    await deliver.deliverChatReply(dich(threadId), ACC, threadId, "Chào bạn");
    assert.equal("dinhDang" in history.getRecentMessages(ACC, threadId)[0]!, false);
  });
});

/**
 * Dòng chữ của tin ở LƯỢT HIỆN TẠI, dựng đúng đường production (`dongTuTinLuot` + `phanCuaTinNguoiDung`,
 * cùng hàm với dòng lịch sử) - để so "lượt này render y hệt lượt sau".
 */
async function dongCuaLuot(msgs: import("./zalo-message-parser.js").ParsedMessage[], trust?: import("../agent/history-to-model-messages.js").SenderTrust): Promise<string> {
  const { dongTuTinLuot } = await import("../agent/agent-turn-content.js");
  const { phanCuaTinNguoiDung } = await import("../agent/phan-cua-tin-nguoi-dung.js");
  const { botTimeZone } = await import("../config/runtime-tuning-settings.js");
  return msgs
    .map((m) => {
      const c = phanCuaTinNguoiDung(dongTuTinLuot(m), { timeZone: botTimeZone(), senderTrust: trust, loadImage: () => null, trangThai: () => "ngoai-ngan-sach", laLuotHienTai: true });
      return typeof c === "string" ? c : (c.filter((p) => p.type === "text").at(-1) as { text: string }).text;
    })
    .join("\n");
}
