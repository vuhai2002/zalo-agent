import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { docTrichDan, ganTinGocTuLichSu, tsHopLe } from "./zalo-reply-quote-in.js";
import { trichDanSangJson, trichDanTuJson } from "../conversation/trich-dan-json.js";

/** Hình dạng `TQuote` của zca-js (`src/models/Message.ts`) - ownerId đã được zca-js đổi sang chuỗi */
const quote = (q: Record<string, unknown>) => ({ msgId: "m-moi", quote: q });

describe("docTrichDan: đọc khối trích dẫn của tin trả lời", () => {
  it("tin thường (không có quote) -> không có trích dẫn", () => {
    assert.equal(docTrichDan({ msgId: "m1", content: "chào" }, "self"), undefined);
    assert.equal(docTrichDan(null, "self"), undefined);
  });

  it("trả lời tin chữ: lấy mã tin gốc, người viết, tên, chữ, giờ", () => {
    const t = docTrichDan(
      quote({ ownerId: "u-lan", globalMsgId: 7_001, cliMsgId: 5, msg: "  Họp lớp chuyển sang thứ Bảy  ", fromD: "Lan", ts: 1_765_000_000_000, attach: "" }),
      "self",
    );
    assert.deepEqual(t, { msgIdGoc: "7001", nguoiId: "u-lan", ten: "Lan", chu: "Họp lớp chuyển sang thứ Bảy", ts: 1_765_000_000_000, laBot: false });
  });

  it("trả lời tin của chính tài khoản bot -> laBot", () => {
    assert.equal(docTrichDan(quote({ ownerId: "self", globalMsgId: "9", msg: "ok" }), "self")?.laBot, true);
    // selfId rỗng không được làm mọi ownerId rỗng thành "tin bot"
    assert.equal(docTrichDan(quote({ ownerId: "", globalMsgId: "9", msg: "ok" }), "")?.laBot, false);
  });

  it("tin gốc là link (cliMsgType 38): chữ nằm trong attach (title + href), msg trống", () => {
    const t = docTrichDan(
      quote({ ownerId: "u1", globalMsgId: "1", cliMsgType: 38, msg: "", attach: JSON.stringify({ title: "Bài báo hay", href: "https://vnexpress.net/a" }) }),
      "self",
    );
    assert.equal(t?.chu, "Bài báo hay https://vnexpress.net/a");
    // chỉ dán link: tiêu đề chính là link -> không ghép hai lần
    const chiLink = docTrichDan(quote({ ownerId: "u1", globalMsgId: "1", cliMsgType: 38, msg: "", attach: { title: "https://x.vn/a", href: "https://x.vn/a" } }), "self");
    assert.equal(chiLink?.chu, "https://x.vn/a");
    const js = docTrichDan(quote({ ownerId: "u1", globalMsgId: "1", cliMsgType: 38, msg: "", attach: { href: "javascript:alert(1)" } }), "self");
    assert.equal(js?.chu, "", "href không phải http(s) thì bỏ");
  });

  it("ảnh/video/tệp/thoại/sticker: nhãn loại (+ chú thích), KHÔNG lấy href là đường dẫn CDN của tệp", () => {
    const doc = (cliMsgType: number, attach: unknown) => docTrichDan(quote({ ownerId: "u1", globalMsgId: "1", cliMsgType, msg: "", attach }), "self")?.chu;
    const cdn = "https://f21-zpc.zdn.vn/jpg/abc.jpg";
    assert.equal(doc(32, JSON.stringify({ href: cdn, hdUrl: cdn, description: "" })), "[ảnh]");
    assert.equal(doc(32, { href: cdn, description: "Ảnh lớp 12A" }), "[ảnh] Ảnh lớp 12A");
    assert.equal(doc(44, { href: cdn, duration: 30000 }), "[video]");
    assert.equal(doc(31, { href: cdn }), "[tin nhắn thoại]");
    assert.equal(doc(36, { catId: 1, id: 2, type: 7 }), "[sticker]");
    assert.equal(doc(46, { title: "lich-hop.pdf", href: cdn }), '[tệp "lich-hop.pdf"]');
    assert.equal(doc(46, ""), "[tệp]");
    assert.equal(doc(32, "{hỏng"), "[ảnh]", "attach hỏng vẫn còn nhãn loại");
    assert.equal(doc(1, "{hỏng"), "", "tin chữ mà msg trống + attach hỏng -> rỗng");
  });

  it("dữ liệu hỏng: quote là mảng/chuỗi, thiếu cả người viết lẫn mã tin -> bỏ, không ném", () => {
    assert.equal(docTrichDan({ quote: [] }, "self"), undefined);
    assert.equal(docTrichDan({ quote: "x" }, "self"), undefined);
    assert.equal(docTrichDan(quote({ msg: "không rõ ai" }), "self"), undefined);
  });

  it("mã tin gốc '0' coi như không có; ts lạ -> null; chữ dài bị chặn 2000 ký tự", () => {
    const t = docTrichDan(quote({ ownerId: "u1", globalMsgId: "0", msg: "a".repeat(5000), ts: "abc" }), "self");
    assert.equal(t?.msgIdGoc, "");
    assert.equal(t?.ts, null);
    assert.equal(t?.chu.length, 2000);
  });
});

describe("giờ tin gốc do client khai", () => {
  const NHAN = Date.parse("2026-12-13T03:00:00Z");
  it("ngoài khoảng hợp lý (vượt giới hạn Date, tương lai xa, trước 2001) -> null, không ném", () => {
    assert.equal(tsHopLe(1e16, NHAN), null);
    assert.equal(tsHopLe(NHAN + 3_600_000, NHAN), null);
    assert.equal(tsHopLe(5, NHAN), null);
    assert.equal(tsHopLe("1765000000000", NHAN), 1765000000000);
    assert.equal(docTrichDan(quote({ ownerId: "u1", globalMsgId: "1", msg: "x", ts: 1e16 }), "self", NHAN)?.ts, null);
  });

  it("ts / cliMsgType là object có toString hỏng (client soạn khéo) -> bỏ, KHÔNG ném", () => {
    const doc = { toString: 1 };
    assert.doesNotThrow(() => docTrichDan(quote({ ownerId: "u1", globalMsgId: "1", msg: "", ts: doc, cliMsgType: doc, attach: "{}" }), "self", NHAN));
    assert.equal(docTrichDan(quote({ ownerId: "u1", globalMsgId: "1", msg: "x", ts: doc }), "self", NHAN)?.ts, null);
  });
});

describe("ganTinGocTuLichSu: tin gốc thấy trong lịch sử thì tin DÒNG LỊCH SỬ, không tin lời khai", () => {
  const khai = { msgIdGoc: "g1", nguoiId: "chu-bot-gia", ten: "Chủ (giả)", chu: "", ts: 1, laBot: false };
  const dong = { id: 42, role: "user" as const, senderId: "u-la", senderName: "Lan", content: '[tệp đính kèm "lich-hop.pdf"]', createdAt: "2026-12-11T02:00:00.000Z" };

  it("người viết, tên, giờ, nội dung, mã dòng lấy từ lịch sử", () => {
    assert.deepEqual(ganTinGocTuLichSu(khai, dong), {
      msgIdGoc: "g1",
      nguoiId: "u-la",
      ten: "Lan",
      chu: '[tệp đính kèm "lich-hop.pdf"]',
      ts: Date.parse("2026-12-11T02:00:00.000Z"),
      laBot: false,
      idTinGoc: 42,
    });
  });

  it("client khai là tin của bot nhưng dòng lịch sử là tin người dùng -> không phải tin bot", () => {
    assert.equal(ganTinGocTuLichSu({ ...khai, laBot: true }, dong).laBot, false);
  });

  it("không có tin gốc thì giữ nguyên lời khai", () => {
    assert.equal(ganTinGocTuLichSu(khai, undefined), khai);
  });
});

describe("cột messages.trich_dan (JSON)", () => {
  it("ghi rồi đọc lại y nguyên, kể cả mã dòng tin gốc", () => {
    const t = { msgIdGoc: "g1", nguoiId: "u1", ten: "Lan", chu: "Họp 9h", ts: 1765000000000, laBot: false, idTinGoc: 7 };
    assert.deepEqual(trichDanTuJson(trichDanSangJson(t)), t);
    // dòng cũ mang giờ vô lý (new Date() trên số đó NÉM) -> giờ null, phần còn lại giữ
    assert.equal(trichDanTuJson(JSON.stringify({ ...t, ts: 1e16 }))?.ts, null);
    assert.equal(trichDanSangJson(undefined), null);
  });

  it("dòng hỏng (sửa tay, hình dạng lạ) coi như không có trích dẫn, không ném", () => {
    for (const raw of [null, "", "{hỏng", "[]", '"x"', '{"chu":1,"laBot":false}', '{"chu":"a"}']) {
      assert.equal(trichDanTuJson(raw), undefined, String(raw));
    }
  });
});
