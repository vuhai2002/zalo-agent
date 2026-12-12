import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ThreadType } from "zca-js";

import { shouldRespond } from "../middleware/allowlist-filter.js";
import type { AccountConfig } from "../config/account-store.js";
import { docTepThoaiVideo, ghiChuMotTep } from "./zalo-media-attachment.js";
import { describeForHistory, parseIncomingMessage } from "./zalo-message-parser.js";

/**
 * Tin thoại / video gửi trong chat. Trước bản này chúng ra `text` rỗng và bị
 * bộ lọc bỏ lặng - người gửi không nhận được gì (241 tin trên prod).
 */

const tinZalo = (msgType: string, content: unknown) => ({
  type: ThreadType.User,
  threadId: "t1",
  isSelf: false,
  data: { msgType, content, uidFrom: "u1", dName: "Hải", msgId: "m1", cliMsgId: "c1", ts: "1765500000000" },
});

const ACC = {
  id: "acc",
  allowlist: { mode: "all", userIds: [] },
  respondToGroups: true,
  groupRequireMention: true,
  groupPassiveListen: true,
} as unknown as AccountConfig;

describe("docTepThoaiVideo", () => {
  it("chat.voice: link ở href, loại thoai, định dạng khai aac dù URL đuôi .amr", () => {
    const f = docTepThoaiVideo("chat.voice", { href: "https://voice-hcm.zdn.vn/a/b.amr", params: "" });
    assert.deepEqual(f, { href: "https://voice-hcm.zdn.vn/a/b.amr", ten: "tin-nhan-thoai.aac", duoiKhai: "aac", coKhai: null, loai: "thoai" });
  });

  it("chat.voice: link ở url khi thiếu href", () => {
    assert.equal(docTepThoaiVideo("chat.voice", { url: "https://voice.zdn.vn/x.aac" })?.href, "https://voice.zdn.vn/x.aac");
  });

  it("chat.video.msg: thời lượng khai (mili giây) và cỡ khai lấy từ params JSON", () => {
    const f = docTepThoaiVideo("chat.video.msg", {
      href: "https://v.dlmd.me/x.mp4",
      params: JSON.stringify({ duration: 83_400, fileSize: "1234", video_width: 720 }),
    });
    assert.equal(f?.loai, "video");
    assert.equal(f?.thoiLuongKhaiMs, 83_400);
    assert.equal(f?.coKhai, 1234);
  });

  it("thời lượng khai vô lý (âm, quá 24 giờ, chữ) bị bỏ chứ không hiển thị", () => {
    for (const duration of [-5, 9e12, "abc"]) {
      const f = docTepThoaiVideo("chat.video.msg", { href: "https://v.dlmd.me/x.mp4", params: JSON.stringify({ duration }) });
      assert.equal(f?.thoiLuongKhaiMs, undefined, String(duration));
    }
  });

  it("không phải thoại/video, thiếu link, link không phải http -> null", () => {
    assert.equal(docTepThoaiVideo("chat.photo", { href: "https://a.zdn.vn/x.jpg" }), null);
    assert.equal(docTepThoaiVideo("chat.voice", { href: "" }), null);
    assert.equal(docTepThoaiVideo("chat.voice", { href: "javascript:alert(1)" }), null);
    assert.equal(docTepThoaiVideo("chat.voice", "chuỗi"), null);
  });
});

describe("ghiChuMotTep", () => {
  const thoai = { href: "h", ten: "t", duoiKhai: "aac", coKhai: null, loai: "thoai" as const };

  it("tin thoại chưa chép / đã chép / hỏng", () => {
    assert.equal(ghiChuMotTep(thoai), " [tin nhắn thoại]");
    assert.equal(ghiChuMotTep({ ...thoai, loiChep: { ok: true, chu: " alo em ơi ", giay: 12.4 } }), " [tin nhắn thoại 00:12, máy chép lời] alo em ơi");
    assert.equal(ghiChuMotTep({ ...thoai, loiChep: { ok: true, chu: "", giay: null } }), " [tin nhắn thoại, máy chép lời] (không nghe thấy lời nói)");
    assert.equal(ghiChuMotTep({ ...thoai, loiChep: { ok: false, lyDo: "hết suất nghe trong giờ này" } }), " [tin nhắn thoại - bot chưa nghe được: hết suất nghe trong giờ này]");
  });

  it("video có / không thời lượng; tệp thường giữ nguyên thẻ cũ có tên trong ngoặc JSON", () => {
    assert.equal(ghiChuMotTep({ href: "h", ten: "v", duoiKhai: "mp4", coKhai: null, loai: "video", thoiLuongKhaiMs: 83_400 }), " [video gửi kèm, dài 01:23]");
    assert.equal(ghiChuMotTep({ href: "h", ten: "v", duoiKhai: "mp4", coKhai: null, loai: "video" }), " [video gửi kèm]");
    assert.equal(ghiChuMotTep({ href: "h", ten: 'a"b.pdf', duoiKhai: "pdf", coKhai: null }), ' [tệp đính kèm "a\\"b.pdf"]');
  });
});

describe("parseIncomingMessage + bộ lọc", () => {
  it("tin thoại: thành tệp để nghe, chữ rỗng, KHÔNG còn bị bộ lọc bỏ", () => {
    const msg = parseIncomingMessage("acc", "self", tinZalo("chat.voice", { href: "https://voice.zdn.vn/x.amr" }));
    assert.equal(msg.text, "");
    assert.equal(msg.files?.[0]?.loai, "thoai");
    assert.equal(describeForHistory(msg), "[tin nhắn thoại]");
    assert.equal(shouldRespond(ACC, msg).respond, true);
  });

  it("video có chú thích: chú thích là chữ, video là tệp để nghe", () => {
    const msg = parseIncomingMessage("acc", "self", tinZalo("chat.video.msg", { href: "https://v.dlmd.me/x.mp4", title: "xem cái này", params: "{}" }));
    assert.equal(msg.text, "xem cái này");
    assert.equal(msg.files?.[0]?.loai, "video");
    assert.equal(describeForHistory(msg), "xem cái này [video gửi kèm]");
  });

  it("tệp âm thanh gửi dạng tệp (share.file .m4a) đi nhóm nghe; tệp pdf vẫn là tài liệu", () => {
    const m4a = parseIncomingMessage("acc", "self", tinZalo("share.file", { href: "https://f.dlfl.vn/a", title: "ghi am.m4a", params: JSON.stringify({ fileExt: "m4a" }) }));
    const pdf = parseIncomingMessage("acc", "self", tinZalo("share.file", { href: "https://f.dlfl.vn/b", title: "bao cao.pdf", params: JSON.stringify({ fileExt: "pdf" }) }));
    assert.equal(m4a.files?.[0]?.loai, "tep-nghe");
    assert.equal(pdf.files?.[0]?.loai, undefined);
    // Thẻ RIÊNG: "[tệp đính kèm]" là tín hiệu gọi doc_file - doc_file không thấy tệp này
    assert.match(describeForHistory(m4a), /\[tệp âm thanh\/video "ghi am\.m4a"\]/);
    assert.match(describeForHistory(pdf), /\[tệp đính kèm "bao cao\.pdf"\]/);
  });
});
