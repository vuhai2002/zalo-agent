import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ThreadType } from "zca-js";
import { laThongBaoHeThong } from "./zalo-system-notice.js";
import { parseIncomingMessage } from "./zalo-message-parser.js";

/**
 * Hình dạng `content` lấy theo tin thật trong kho lưu trữ (chỉ giữ khóa, chữ tự đặt).
 * Ca kết bạn / ghim là đúng hai mẫu bot từng trả lời vào trên prod.
 */
const THONG_BAO: [string, string, unknown][] = [
  ["ghim tin", "webchat", { action: "msginfo.actionlist", title: "Hải đã ghim tin nhắn.", params: "{}" }],
  ["kết bạn (thẻ)", "chat.ecard", { action: "show.profile", title: "Bạn vừa kết bạn với Lan", params: "{}" }],
  ["bình chọn", "group.poll", { action: "vote", title: "", params: "{}" }],
  ["thẻ thông báo", "chat.list.action", [{ title: "Đăng nhập Zalo trên máy tính thành công" }]],
  ["thẻ nội dung", "chat.webcontent", { action: "zinstant.bankcard", params: "{}" }],
  ["thẻ nội dung v2", "chat.webcontent.v2", { zinstant_msg: "{}", action: "" }],
  ["cuộc gọi nhỡ", "chat.recommended", { action: "recommened.misscall", title: "Bạn bị nhỡ cuộc gọi", description: "" }],
  ["cuộc gọi", "chat.recommended", { action: "recommened.calltime", title: "Cuộc gọi thoại đi", description: "120" }],
  ["gọi nhóm", "chat.recommended", { action: "recommened.groupcall", title: "Cuộc gọi nhóm", description: "" }],
];

const TIN_THAT: [string, string, unknown][] = [
  ["chữ thường", "webchat", "chào bot"],
  ["chữ có định dạng", "webchat", { action: "rtf", title: "Thư mời", params: '{"styles":[]}' }],
  ["ảnh", "chat.photo", { title: "", href: "https://x.zdn.vn/a.jpg" }],
  ["tin thoại", "chat.voice", { href: "https://x.zdn.vn/a.aac", params: "{}" }],
  ["tệp", "share.file", { title: "a.pdf", href: "https://x.dlfl.vn/a", params: "{}" }],
  ["link", "chat.recommended", { action: "recommened.link", title: "xem cái này", href: "https://vnexpress.net" }],
  ["danh thiếp", "chat.recommended", { action: "recommened.user", title: "Bích Thu", params: "123456", description: "{}" }],
  ["sticker", "chat.sticker", { id: 1, catId: 2, type: 3 }],
];

describe("laThongBaoHeThong", () => {
  for (const [ten, msgType, content] of THONG_BAO) {
    it(`thông báo: ${ten}`, () => assert.equal(laThongBaoHeThong(msgType, content), true));
  }
  for (const [ten, msgType, content] of TIN_THAT) {
    it(`tin người dùng gửi: ${ten}`, () => assert.equal(laThongBaoHeThong(msgType, content), false));
  }
  it("action msginfo trên loại tin khác webchat không tính (chỉ tin webchat mang thông báo đó)", () => {
    assert.equal(laThongBaoHeThong("chat.photo", { action: "msginfo.actionlist" }), false);
  });
});

describe("parseIncomingMessage - gắn cờ thông báo hệ thống", () => {
  const tin = (msgType: string, content: unknown) =>
    parseIncomingMessage("acc", "self", { threadId: "t", type: ThreadType.Group, data: { msgType, content, uidFrom: "u" } });

  it("tin ghim thật đi qua parser thì mang cờ", () => {
    assert.equal(tin("webchat", THONG_BAO[0]![2]).thongBaoHeThong, true);
  });
  it("tin chữ thường thì không có trường cờ (không phải false - fixture cũ so deepEqual)", () => {
    assert.equal("thongBaoHeThong" in tin("webchat", "chào"), false);
  });
});
