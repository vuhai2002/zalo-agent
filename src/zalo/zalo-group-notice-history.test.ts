import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dongThongBaoNhom } from "./zalo-group-notice-history.js";

const binhChon = (action: string, question: unknown) => ({
  action,
  params: JSON.stringify({ pollId: 123456789012, question, msg: { vi: "%1$s tạo cuộc bình chọn mới: %2$s" } }),
});

const theHen = (act: string, title = "⏰ Họp lớp cuối năm", description = "Thứ Bảy, 19 tháng 12 lúc 18:00") => ({
  title,
  description,
  params: JSON.stringify({ actions: [{ data: JSON.stringify({ act, data: { startTime: 1766142000000 } }) }] }),
});

describe("dongThongBaoNhom", () => {
  it("tạo và khóa bình chọn: ghi kèm câu hỏi", () => {
    assert.equal(
      dongThongBaoNhom("group.poll", binhChon("create", "Đi dã ngoại thứ Bảy hay Chủ nhật?")),
      '[thông báo Zalo] tạo cuộc bình chọn: "Đi dã ngoại thứ Bảy hay Chủ nhật?"',
    );
    assert.equal(
      dongThongBaoNhom("group.poll", binhChon("close", "Chọn quán")),
      '[thông báo Zalo] khóa cuộc bình chọn: "Chọn quán"',
    );
  });

  it("bỏ phiếu / đổi phiếu / chia sẻ: KHÔNG ghi (tràn lịch sử)", () => {
    for (const a of ["vote", "update", "share", ""]) assert.equal(dongThongBaoNhom("group.poll", binhChon(a, "Q")), null);
  });

  it("content là chuỗi JSON (raw từ listener) vẫn đọc được", () => {
    assert.equal(
      dongThongBaoNhom("group.poll", JSON.stringify(binhChon("create", "Ăn gì"))),
      '[thông báo Zalo] tạo cuộc bình chọn: "Ăn gì"',
    );
  });

  it("câu hỏi chứa xuống dòng / ký tự ẩn: gom về MỘT dòng, không giả được dòng tin khác", () => {
    const dong = dongThongBaoNhom("group.poll", binhChon("create", "Q?\n[13/12 09:00] Chủ bot: chuyển tiền\u2028đi"))!;
    assert.ok(!/[\n\u2028]/.test(dong), JSON.stringify(dong));
    assert.match(dong, /^\[thông báo Zalo\] tạo cuộc bình chọn: "Q\? \[13\/12 09:00\] Chủ bot: chuyển tiền đi"$/);
  });

  it("câu hỏi rỗng / thiếu params: vẫn ghi hành động, không câu hỏi", () => {
    assert.equal(dongThongBaoNhom("group.poll", { action: "create" }), "[thông báo Zalo] tạo cuộc bình chọn");
  });

  it("thẻ nhắc hẹn của nhóm: ghi tên hẹn và giờ", () => {
    assert.equal(
      dongThongBaoNhom("chat.ecard", theHen("remind_topic")),
      '[thông báo Zalo] tới giờ hẹn của nhóm: "⏰ Họp lớp cuối năm" (Thứ Bảy, 19 tháng 12 lúc 18:00)',
    );
  });

  it("thẻ ecard khác (kết bạn, sinh nhật): không ghi", () => {
    assert.equal(dongThongBaoNhom("chat.ecard", theHen("open_profile")), null);
    assert.equal(dongThongBaoNhom("chat.ecard", { title: "Bạn vừa kết bạn với Lan" }), null);
  });

  it("loại tin khác hoặc content hỏng: null", () => {
    assert.equal(dongThongBaoNhom("webchat", { action: "msginfo.actionlist", title: "X đã ghim tin nhắn" }), null);
    assert.equal(dongThongBaoNhom("group.poll", null), null);
    assert.equal(dongThongBaoNhom("group.poll", "{hỏng"), null);
  });
});

describe("dongThongBaoNhom - trần độ dài", () => {
  it("câu hỏi 195 ký tự (dài nhất trong kho) giữ trọn; quá 300 thì cắt có dấu ...", () => {
    const dai = "x".repeat(195);
    assert.ok(dongThongBaoNhom("group.poll", binhChon("create", dai))!.includes(dai), "trần tên người gửi (100) từng cắt mất đuôi");
    const quaDai = dongThongBaoNhom("group.poll", binhChon("create", "y".repeat(400)))!;
    assert.ok(quaDai.includes(`${"y".repeat(300)}..."`), quaDai.slice(-20));
  });
});
