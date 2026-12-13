import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ThreadType } from "zca-js";
import type { AccountConfig } from "../config/account-store.js";
import type { ParsedMessage } from "../zalo/zalo-message-parser.js";
import { shouldRespond } from "./allowlist-filter.js";

// allowlist-filter không chạm src/config/env.ts nên import tĩnh được bình thường

function makeAccount(overrides: Partial<AccountConfig> = {}): AccountConfig {
  return {
    id: "acc-test",
    label: "Test",
    enabled: true,
    loai: "ca_nhan" as const,
    coBotToken: false,
    agentId: "agent-test",
    allowlist: { mode: "all", userIds: [] },
    groupRequireMention: true,
    respondToGroups: true,
    groupPassiveListen: true,
    autoReactEnabled: true,
    autoReactIcon: "heart",
    typingIndicatorEnabled: true,
    disabledTools: [],
    autoAcceptFriends: false,
    autoAcceptFriendDelayMinutes: 1,
    ...overrides,
  };
}

function makeMessage(overrides: Partial<ParsedMessage> = {}): ParsedMessage {
  return {
    accountId: "acc-test",
    threadId: "thread-1",
    threadType: ThreadType.User,
    isGroup: false,
    senderId: "user-1",
    senderName: "Người dùng",
    text: "chào bot",
    images: [],
    msgId: "m1",
    cliMsgId: "c1",
    isSelf: false,
    mentionsMe: false,
    sentAt: new Date().toISOString(),
    rawData: {},
    ...overrides,
  };
}

describe("shouldRespond", () => {
  it("bỏ qua tin do chính bot gửi", () => {
    const decision = shouldRespond(makeAccount(), makeMessage({ isSelf: true }));
    assert.equal(decision.respond, false);
  });

  it("thông báo hệ thống của Zalo: không trả lời, không ghi lịch sử - kể cả khi có mention hay nghe thụ động", () => {
    const thongBao = { text: "Hải đã ghim tin nhắn.", thongBaoHeThong: true as const };
    for (const msg of [
      makeMessage(thongBao),
      makeMessage({ ...thongBao, isGroup: true, threadType: ThreadType.Group, mentionsMe: true }),
      makeMessage({ ...thongBao, isGroup: true, threadType: ThreadType.Group, mentionsMe: false }),
    ]) {
      const d = shouldRespond(makeAccount({ groupPassiveListen: true }), msg);
      assert.deepEqual([d.respond, d.record], [false, false]);
    }
    // Thread đang tắt bot vốn "chỉ ghi lịch sử" - thông báo hệ thống cũng không được ghi
    const d = shouldRespond(makeAccount(), makeMessage(thongBao), false);
    assert.deepEqual([d.respond, d.record], [false, false]);
  });

  it("bình chọn / giờ hẹn của nhóm: CHỈ ghi lịch sử, không bao giờ trả lời - kể cả khi được @", () => {
    const nhom = { isGroup: true, threadType: ThreadType.Group };
    const thongBao = { text: '[thông báo Zalo] tạo cuộc bình chọn: "Đi đâu?"', thongBaoHeThong: true as const, thongBaoGhiLichSu: true as const };
    for (const mentionsMe of [true, false]) {
      const d = shouldRespond(makeAccount(), makeMessage({ ...thongBao, ...nhom, mentionsMe }));
      assert.deepEqual([d.respond, d.record], [false, true], `mentionsMe=${mentionsMe}`);
    }
    // Nhóm bot không trả lời lời nào thì cũng bắt @ mới trả - vẫn ghi để biết ngữ cảnh
    const khongBatMention = shouldRespond(makeAccount({ groupRequireMention: false, groupPassiveListen: false }), makeMessage({ ...thongBao, ...nhom }));
    assert.deepEqual([khongBatMention.respond, khongBatMention.record], [false, true]);
  });

  it("bình chọn trong nhóm mà nhóm không được ghi (tắt nhóm / tắt nghe thụ động): bỏ hẳn", () => {
    const nhom = { isGroup: true, threadType: ThreadType.Group };
    const thongBao = { text: "[thông báo Zalo] khóa cuộc bình chọn", thongBaoHeThong: true as const, thongBaoGhiLichSu: true as const };
    for (const acc of [makeAccount({ respondToGroups: false }), makeAccount({ groupPassiveListen: false })]) {
      const d = shouldRespond(acc, makeMessage({ ...thongBao, ...nhom }));
      assert.deepEqual([d.respond, d.record], [false, false]);
    }
  });

  it("bình chọn của người NGOÀI allowlist ở nhóm không nghe thụ động: bỏ, như tin thường của họ", () => {
    const nhom = { isGroup: true, threadType: ThreadType.Group, senderId: "nguoi-la" };
    const thongBao = { text: '[thông báo Zalo] tạo cuộc bình chọn: "x"', thongBaoHeThong: true as const, thongBaoGhiLichSu: true as const };
    const acc = makeAccount({ groupRequireMention: false, groupPassiveListen: false, allowlist: { mode: "list", userIds: ["user-1"] } });
    const tinThuong = shouldRespond(acc, makeMessage({ ...nhom, text: "chào" }));
    assert.deepEqual([tinThuong.respond, tinThuong.record], [false, false], "tiền đề: tin thường của người lạ bị bỏ");
    const d = shouldRespond(acc, makeMessage({ ...thongBao, ...nhom }));
    assert.deepEqual([d.respond, d.record], [false, false], "thông báo không được lách allowlist");
    // Nhóm nghe thụ động thì tin thường của người ngoài allowlist vốn vẫn được ghi - thông báo cũng vậy
    const thuDong = shouldRespond(makeAccount({ allowlist: { mode: "list", userIds: ["user-1"] } }), makeMessage({ ...thongBao, ...nhom }));
    assert.deepEqual([thuDong.respond, thuDong.record], [false, true]);
  });

  it("bỏ qua tin không có text lẫn ảnh (sticker, voice...)", () => {
    const decision = shouldRespond(makeAccount(), makeMessage({ text: "   " }));
    assert.equal(decision.respond, false);
  });

  it("nhận tin chỉ có tệp đính kèm, không có chữ (người dùng gửi pdf/docx trơn)", () => {
    const msg = makeMessage({
      text: "",
      files: [{ href: "https://fg1.dlfl.vn/x", ten: "a.pdf", duoiKhai: "pdf", coKhai: 1 }],
    });
    assert.equal(shouldRespond(makeAccount(), msg).respond, true);
  });

  it("nhận tin chỉ có ảnh, không có chữ", () => {
    const msg = makeMessage({ text: "", images: [{ url: "https://example.com/a.jpg" }] });
    assert.equal(shouldRespond(makeAccount(), msg).respond, true);
  });

  it("bỏ qua group khi account tắt trả lời group", () => {
    const account = makeAccount({ respondToGroups: false });
    const msg = makeMessage({ isGroup: true, threadType: ThreadType.Group, mentionsMe: true });
    assert.equal(shouldRespond(account, msg).respond, false);
  });

  it("group không @mention + passive listen: không trả lời nhưng ghi history", () => {
    const msg = makeMessage({ isGroup: true, threadType: ThreadType.Group, mentionsMe: false });
    const decision = shouldRespond(makeAccount(), msg);
    assert.equal(decision.respond, false);
    assert.equal(decision.record, true);
  });

  it("group không @mention + tắt passive listen: bỏ qua hẳn", () => {
    const account = makeAccount({ groupPassiveListen: false });
    const msg = makeMessage({ isGroup: true, threadType: ThreadType.Group, mentionsMe: false });
    const decision = shouldRespond(account, msg);
    assert.equal(decision.respond, false);
    assert.equal(decision.record, false);
  });

  it("thread tắt bot: không trả lời nhưng vẫn ghi history", () => {
    const decision = shouldRespond(makeAccount(), makeMessage(), false);
    assert.equal(decision.respond, false);
    assert.equal(decision.record, true);
  });

  it("ngoài allowlist thì không ghi gì kể cả khi thread tắt bot", () => {
    const account = makeAccount({ allowlist: { mode: "list", userIds: ["user-9"] } });
    const decision = shouldRespond(account, makeMessage({ senderId: "user-1" }), false);
    assert.equal(decision.record, false);
  });

  it("tin của chính bot không bao giờ được ghi passive", () => {
    const decision = shouldRespond(makeAccount(), makeMessage({ isSelf: true }));
    assert.equal(decision.record, false);
  });

  it("tin được trả lời thì cũng được ghi history", () => {
    const decision = shouldRespond(makeAccount(), makeMessage());
    assert.equal(decision.respond, true);
    assert.equal(decision.record, true);
  });

  it("trả lời trong group khi có @mention bot", () => {
    const msg = makeMessage({ isGroup: true, threadType: ThreadType.Group, mentionsMe: true });
    assert.equal(shouldRespond(makeAccount(), msg).respond, true);
  });

  it("trả lời trong group không cần mention khi groupRequireMention=false", () => {
    const account = makeAccount({ groupRequireMention: false });
    const msg = makeMessage({ isGroup: true, threadType: ThreadType.Group, mentionsMe: false });
    assert.equal(shouldRespond(account, msg).respond, true);
  });

  it("chặn sender ngoài allowlist khi mode=list", () => {
    const account = makeAccount({ allowlist: { mode: "list", userIds: ["user-9"] } });
    const decision = shouldRespond(account, makeMessage({ senderId: "user-1" }));
    assert.equal(decision.respond, false);
    assert.match(decision.reason, /allowlist/);
  });

  it("cho qua sender nằm trong allowlist khi mode=list", () => {
    const account = makeAccount({ allowlist: { mode: "list", userIds: ["user-1"] } });
    assert.equal(shouldRespond(account, makeMessage({ senderId: "user-1" })).respond, true);
  });

  it("mode=all thì không lọc theo userIds", () => {
    const account = makeAccount({ allowlist: { mode: "all", userIds: ["user-9"] } });
    assert.equal(shouldRespond(account, makeMessage({ senderId: "user-1" })).respond, true);
  });
});
